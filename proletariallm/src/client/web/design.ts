import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { AgentEventSink } from "@/core/agent/types";
import type { AppRuntime } from "@/core/app/runtime";
import { buildPreview, capturePng, createDesignStore, exportHtml, elementSource, runDesignTurn, typedDesignText, type DesignKind, type DesignSummary, type PreviewMode } from "@/core/design";
import { createToolServices } from "@/runtime/tools";
import { asSessionId, type ImageRef } from "@/shared/types";
import { createSessionState, type SessionState } from "@/state/session";
import { createStore } from "@/state/store";
import { itemsFromMessages } from "./history";
import type { UiItem } from "./state";

export interface OpenDesign { name: string; title: string; kind: DesignKind; items: UiItem[]; versions: number[] }
export interface DesignExport { bytes: Uint8Array | string; type: string; file: string }

/** Alles, was die Oberfläche mit Entwürfen tut. Das Gespräch zu jedem Entwurf liegt getrennt von den Sitzungen des Agenten. */
export interface DesignDesk {
  list(): Promise<DesignSummary[]>;
  create(input: { title: string; kind: DesignKind; purpose: string }): Promise<string>;
  open(name: string): Promise<OpenDesign>;
  has(name: string, id: string): Promise<boolean>;
  run(name: string, turn: { text: string; selected?: string; images: ImageRef[] }, events: AgentEventSink, signal: AbortSignal): Promise<void>;
  /** hält den Stand als Fassung fest, wenn er sich geändert hat */
  save(name: string): Promise<number[]>;
  restore(name: string, version: number): Promise<number[]>;
  preview(name: string, mode: PreviewMode, version?: number): Promise<string>;
  export(name: string, format: "html" | "png", width: number): Promise<DesignExport>;
}

export function createDesignDesk(runtime: AppRuntime): DesignDesk {
  const { cwd, projectRoot } = runtime.runtimeContext;
  const store = createDesignStore(cwd);
  const talkFile = (name: string) => join(cwd, ".proletaria", "design", `${name}.json`);

  /** Nur nach store.meta aufrufen: Das prüft den Namen */
  async function talk(name: string): Promise<SessionState> {
    try {
      const saved = JSON.parse(await readFile(talkFile(name), "utf8")) as SessionState;
      if (Array.isArray(saved.messages) && saved.context && saved.artifacts) return saved;
    } catch { /* neu oder unlesbar: von vorn */ }
    return createSessionState(asSessionId(`design-${name}`), cwd, projectRoot);
  }

  return {
    list: () => store.list(),
    async create(input) {
      const { name } = await store.create(input);
      // Wurde ein Entwurf gleichen Namens gelöscht, gehört sein Gespräch nicht zum neuen
      await rename(talkFile(name), `${talkFile(name)}.alt-${Date.now()}`).catch((error: NodeJS.ErrnoException) => { if (error.code !== "ENOENT") throw error; });
      return name;
    },
    has: async (name, id) => elementSource(await store.read(name), id) !== undefined,
    async open(name) {
      const { title, kind } = await store.meta(name);
      const items = itemsFromMessages((await talk(name)).messages).map((item) => (item.kind === "user" ? { ...item, text: typedDesignText(item.text) } : item));
      return { name, title, kind, items, versions: await store.versions(name) };
    },
    async run(name, { text, selected, images }, events, signal) {
      await store.meta(name);
      const session = createStore(await talk(name));
      const before = session.getState();
      try {
        const { config } = runtime.appStore.getState();
        await runDesignTurn({
          provider: runtime.providerRegistry.get(config.providerId), appStore: runtime.appStore, sessionStore: session, runtimeContext: runtime.runtimeContext,
          services: createToolServices({ askPermission: runtime.services.askPermission, signal }),
          images: runtime.images, contextTokens: runtime.contextTokens, visionModel: runtime.settings.visionModel, toolHooks: runtime.hooks,
          events, store, name, text, selected, attached: images
        });
      } finally {
        if (session.getState() !== before) {
          await mkdir(dirname(talkFile(name)), { recursive: true });
          await writeFile(`${talkFile(name)}.tmp`, JSON.stringify(session.getState()), "utf8");
          await rename(`${talkFile(name)}.tmp`, talkFile(name));
        }
      }
    },
    async save(name) { await store.saveVersion(name); return store.versions(name); },
    async restore(name, version) { await store.restore(name, version); return store.versions(name); },
    async preview(name, mode, version) {
      const html = await store.read(name, version);
      return html && buildPreview(html, mode, crypto.randomUUID());
    },
    async export(name, format, width) {
      const html = await store.read(name);
      if (!html) throw new Error("Der Entwurf ist noch leer.");
      return format === "html"
        ? { bytes: exportHtml(html), type: "text/html; charset=utf-8", file: `${name}.html` }
        : { bytes: await capturePng(html, width), type: "image/png", file: `${name}-${width}.png` };
    }
  };
}
