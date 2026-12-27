import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { AgentEventSink } from "@/core/agent/types";
import type { AppRuntime } from "@/core/app/runtime";
import { applyOp, blankCanvas, buildPreview, capturePng, createDesignStore, designPdf, elementSource, exportFormats, exportHtml, logoBox, logoIco, logoPng, logoSvg, runDesignTurn, typedDesignText, type CanvasOp, type CanvasSize, type DesignKind, type DesignSummary, type ExportFormat, type PreviewMode } from "@/core/design";
import { createToolServices } from "@/runtime/tools";
import { asSessionId, type ImageRef } from "@/shared/types";
import { createSessionState, type SessionState } from "@/state/session";
import { createStore } from "@/state/store";
import { itemsFromMessages } from "./history";
import type { DesignHistory, UiItem } from "./state";

export interface OpenDesign { name: string; title: string; kind: DesignKind; size?: CanvasSize; items: UiItem[]; versions: number[] }
export interface DesignExport { bytes: Uint8Array | string; type: string; file: string }

const MAX_STEPS = 50;
/** So lange zählt derselbe Handgriff als einer, etwa wiederholtes Schieben mit der Tastatur */
const SAME_MS = 1000;
/** Ganze Stände im Speicher. now: was zuletzt geschrieben wurde; weicht die Datei ab, war jemand anders daran */
interface Steps { undo: string[]; redo: string[]; now?: string; last?: { key: string; at: number } }

/** Alles, was die Oberfläche mit Entwürfen tut. Das Gespräch zu jedem Entwurf liegt getrennt von den Sitzungen des Agenten. */
export interface DesignDesk {
  list(): Promise<DesignSummary[]>;
  /** blank: gleich mit leerer Fläche */
  create(input: { title: string; kind: DesignKind; purpose: string; size?: CanvasSize; blank?: boolean }): Promise<string>;
  open(name: string): Promise<OpenDesign>;
  has(name: string, id: string): Promise<boolean>;
  run(name: string, turn: { text: string; selected?: string; images: ImageRef[] }, events: AgentEventSink, signal: AbortSignal): Promise<void>;
  /** Handgriff des Nutzers, ohne Modell */
  edit(name: string, op: CanvasOp): Promise<DesignHistory>;
  step(name: string, direction: "undo" | "redo"): Promise<DesignHistory>;
  history(): DesignHistory;
  /** Rückgängig reicht nur bis hierher */
  forget(): void;
  /** hält den Stand als Fassung fest, wenn er sich geändert hat */
  save(name: string): Promise<number[]>;
  restore(name: string, version: number): Promise<number[]>;
  /** size: Maße eines Logos */
  preview(name: string, mode: PreviewMode, version?: number): Promise<{ html: string; size?: CanvasSize }>;
  export(name: string, format: ExportFormat, width: number): Promise<DesignExport>;
}

export function createDesignDesk(runtime: AppRuntime): DesignDesk {
  const { cwd, projectRoot } = runtime.runtimeContext;
  const store = createDesignStore(cwd);
  // Es ist immer nur ein Entwurf offen
  let steps: Steps = { undo: [], redo: [] };
  const history = (): DesignHistory => ({ undo: steps.undo.length > 0, redo: steps.redo.length > 0 });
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
    async create({ blank, ...input }) {
      const { name, size } = await store.create(input);
      // Wurde ein Entwurf gleichen Namens gelöscht, gehört sein Gespräch nicht zum neuen
      await rename(talkFile(name), `${talkFile(name)}.alt-${Date.now()}`).catch((error: NodeJS.ErrnoException) => { if (error.code !== "ENOENT") throw error; });
      if (blank && size) { await store.write(name, blankCanvas(input.title, size)); await store.saveVersion(name); }
      return name;
    },
    has: async (name, id) => elementSource(await store.read(name), id) !== undefined,
    async open(name) {
      const { title, kind, size } = await store.meta(name);
      const items = itemsFromMessages((await talk(name)).messages).map((item) => (item.kind === "user" ? { ...item, text: typedDesignText(item.text) } : item));
      return { name, title, kind, ...(size ? { size } : {}), items, versions: await store.versions(name) };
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
    history,
    async edit(name, op) {
      const before = await store.read(name);
      if (steps.now !== before) steps = { undo: [], redo: [] };
      const next = applyOp(before, op);
      if (next === before) return history();
      await store.write(name, next);
      const key = op.op === "style" || op.op === "text" ? JSON.stringify([op.op, op.id, op.op === "style" ? Object.keys(op.set).sort() : op.part]) : "";
      const at = Date.now();
      const same = key !== "" && steps.last?.key === key && at - steps.last.at < SAME_MS;
      steps = { undo: same ? steps.undo : [...steps.undo, before].slice(-MAX_STEPS), redo: [], now: await store.read(name), last: { key, at } };
      return history();
    },
    async step(name, direction) {
      const before = await store.read(name);
      if (steps.now !== undefined && steps.now !== before) {
        steps = { undo: [], redo: [] };
        throw new Error("Die Datei wurde inzwischen geändert. Ältere Stände findest du bei den Fassungen.");
      }
      const target = steps[direction].at(-1);
      if (target === undefined) throw new Error(direction === "undo" ? "Nichts mehr rückgängig zu machen." : "Nichts mehr zu wiederholen.");
      await store.write(name, target);
      const [undo, redo] = direction === "undo" ? [steps.undo.slice(0, -1), [...steps.redo, before]] : [[...steps.undo, before], steps.redo.slice(0, -1)];
      steps = { undo, redo, now: await store.read(name) };
      return history();
    },
    forget() { steps = { undo: [], redo: [] }; },
    async save(name) { await store.saveVersion(name); return store.versions(name); },
    async restore(name, version) { await store.restore(name, version); return store.versions(name); },
    async preview(name, mode, version) {
      const html = await store.read(name, version);
      const { kind } = await store.meta(name);
      return { html: html && buildPreview(html, mode, crypto.randomUUID(), kind === "logo"), size: kind === "logo" ? logoBox(html) : undefined };
    },
    async export(name, format, width) {
      const html = await store.read(name);
      if (!html) throw new Error("Der Entwurf ist noch leer.");
      const { kind, size } = await store.meta(name);
      if (!exportFormats(kind).includes(format)) throw new Error("Dieses Format gibt es für diese Art nicht.");
      if (format === "svg") return { bytes: await logoSvg(html), type: "image/svg+xml", file: `${name}.svg` };
      if (format === "ico") return { bytes: await logoIco(html), type: "image/x-icon", file: `${name}.ico` };
      if (format === "pdf") return { bytes: await designPdf(html, kind, size), type: "application/pdf", file: `${name}.pdf` };
      if (kind === "logo") { const side = width >= 1024 ? 1024 : 512; return { bytes: await logoPng(html, side), type: "image/png", file: `${name}-${side}.png` }; }
      return format === "html"
        ? { bytes: exportHtml(html), type: "text/html; charset=utf-8", file: `${name}.html` }
        : { bytes: await capturePng(html, size?.width ?? width, size?.height), type: "image/png", file: `${name}-${size?.width ?? width}.png` };
    }
  };
}
