import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { AgentEventSink } from "@/core/agent/types";
import type { AppRuntime } from "@/core/app/runtime";
import { applyOp, blankCanvas, buildPreview, capturePng, createDesignStore, designPdf, elementSource, exportFormats, exportHtml, isReview, logoBox, logoIco, logoPng, logoSvg, runDesignReview, runDesignTurn, styleFrom, typedDesignText, type CanvasOp, type CanvasSize, type DesignKind, type DesignStyle, type DesignSummary, type ExportFormat, type PictureOp, type PreviewMode, type Variant } from "@/core/design";
import { normalizeImage } from "@/core/images";
import { createToolServices } from "@/runtime/tools";
import { asSessionId, type ImageRef } from "@/shared/types";
import { createSessionState, type SessionState } from "@/state/session";
import { createStore } from "@/state/store";
import { itemsFromMessages } from "./history";
import type { DesignHistory, UiItem } from "./state";

export interface OpenDesign { name: string; title: string; kind: DesignKind; size?: CanvasSize; items: UiItem[]; versions: number[]; variants?: Variant[]; /** Farben des Stils, mit dem er angelegt wurde */ colors?: string[] }
export interface DesignExport { bytes: Uint8Array | string; type: string; file: string }

const REVIEWED = "Selbst geprüft: Das Modell hat sich den Entwurf angesehen.";
const MAX_STEPS = 50;
/** So lange zählt derselbe Handgriff als einer, etwa wiederholtes Schieben mit der Tastatur */
const SAME_MS = 1000;
/** Ganze Stände im Speicher. now: was zuletzt geschrieben wurde; weicht die Datei ab, war jemand anders daran */
interface Steps { undo: string[]; redo: string[]; now?: string; last?: { key: string; at: number } }

/** Alles, was die Oberfläche mit Entwürfen tut. Das Gespräch zu jedem Entwurf liegt getrennt von den Sitzungen des Agenten. */
export interface DesignDesk {
  list(): Promise<DesignSummary[]>;
  /** blank: gleich mit leerer Fläche */
  create(input: { title: string; kind: DesignKind; purpose: string; size?: CanvasSize; blank?: boolean; check?: boolean; /** false: ohne den Stil des Ordners */ style?: boolean }): Promise<string>;
  /** from: ein Vorschlag, abgelesen an diesem Entwurf */
  style(from?: string): Promise<DesignStyle | undefined>;
  setStyle(style: DesignStyle | null): Promise<void>;
  open(name: string): Promise<OpenDesign>;
  has(name: string, id: string): Promise<boolean>;
  run(name: string, turn: { text: string; selected?: string; images: ImageRef[]; /** ohne das bisherige Gespräch */ fresh?: boolean; /** Der Titel muss als Schrift im Logo stehen */ named?: boolean }, events: AgentEventSink, signal: AbortSignal): Promise<void>;
  /** Handgriff des Nutzers, ohne Modell */
  edit(name: string, op: CanvasOp): Promise<DesignHistory>;
  /** legt das Bild neben den Entwurf und setzt es ein; selected: dahinter oder an dessen Stelle */
  addPicture(name: string, bytes: Uint8Array, selected?: string): Promise<DesignHistory>;
  step(name: string, direction: "undo" | "redo"): Promise<DesignHistory>;
  history(): DesignHistory;
  /** Rückgängig reicht nur bis hierher */
  forget(): void;
  /** hält den Stand als Fassung fest, wenn er sich geändert hat */
  save(name: string): Promise<number[]>;
  restore(name: string, version: number): Promise<number[]>;
  /** hält den Stand als Variante fest und macht Platz für die nächste. false: Es ist nichts entstanden */
  keepVariant(name: string, title: string): Promise<boolean>;
  /** macht eine Variante zum Entwurf; die anderen bleiben als Fassungen */
  pick(name: string, version: number): Promise<void>;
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

  const variantTalk = (name: string, version: number) => join(cwd, ".proletaria", "design", `${name}.v${version}.json`);

  /** Nur nach store.meta aufrufen: Das prüft den Namen */
  async function talk(name: string): Promise<SessionState> {
    try {
      const saved = JSON.parse(await readFile(talkFile(name), "utf8")) as SessionState;
      if (Array.isArray(saved.messages) && saved.context && saved.artifacts) return saved;
    } catch { /* neu oder unlesbar: von vorn */ }
    return createSessionState(asSessionId(`design-${name}`), cwd, projectRoot);
  }

  async function change(name: string, op: CanvasOp | PictureOp): Promise<DesignHistory> {
    const before = await store.read(name);
    if (steps.now !== before) steps = { undo: [], redo: [] };
    const next = applyOp(before, op);
    if (next === before) return history();
    await store.write(name, next);
    const key = op.op === "style" || op.op === "text" || op.op === "transform" ? JSON.stringify([op.op, op.id, op.op === "style" ? Object.keys(op.set).sort() : op.op === "text" ? op.part : ""]) : "";
    const at = Date.now();
    const same = key !== "" && steps.last?.key === key && at - steps.last.at < SAME_MS;
    steps = { undo: same ? steps.undo : [...steps.undo, before].slice(-MAX_STEPS), redo: [], now: await store.read(name), last: { key, at } };
    return history();
  }

  return {
    list: () => store.list(),
    async style(from) {
      if (from === undefined) return store.style();
      const { kind } = await store.meta(from);
      const html = await store.inline(from, await store.read(from));
      if (!html) throw new Error("Der Entwurf ist noch leer.");
      const [found, saved] = await Promise.all([styleFrom(html, kind), store.style()]);
      const logo = kind === "logo" ? from : saved?.logo;
      return { ...found, ...(logo ? { logo } : {}) };
    },
    setStyle: (style) => store.setStyle(style),
    async create({ blank, style: wanted = true, ...input }) {
      const style = wanted ? await store.style() : undefined;
      const { name, size } = await store.create({ ...input, style });
      // Ohne Browser oder ohne das Logo entsteht der Entwurf trotzdem
      if (style?.logo && input.kind !== "logo") try { await store.savePicture(name, Buffer.from(await logoSvg(await store.read(style.logo))), "svg"); } catch { /* dann ohne */ }
      // Wurde ein Entwurf gleichen Namens gelöscht, gehört sein Gespräch nicht zum neuen
      await rename(talkFile(name), `${talkFile(name)}.alt-${Date.now()}`).catch((error: NodeJS.ErrnoException) => { if (error.code !== "ENOENT") throw error; });
      if (blank && size) { await store.write(name, blankCanvas(input.title, size)); await store.saveVersion(name); }
      return name;
    },
    has: async (name, id) => elementSource(await store.read(name), id) !== undefined,
    async open(name) {
      const { title, kind, size, variants: noted, style } = await store.meta(name);
      const versions = await store.versions(name);
      // Wurde fassungen/ von Hand geleert, gäbe es sonst nichts mehr zu wählen und kein Weiter
      const left = noted?.filter(({ version }) => versions.includes(version));
      const variants = left?.length ? left : undefined;
      if (noted && left!.length < noted.length) await store.setVariants(name, variants);
      const items = itemsFromMessages((await talk(name)).messages).map((item): UiItem => (item.kind !== "user" ? item : isReview(item.text) ? { id: item.id, kind: "notice", text: REVIEWED, level: "info" } : { ...item, text: typedDesignText(item.text) }));
      return { name, title, kind, ...(size ? { size } : {}), items, versions, ...(variants ? { variants } : {}), ...(style ? { colors: Object.values(style.colors) } : {}) };
    },
    async run(name, { text, selected, images, fresh, named }, events, signal) {
      const { check, title } = await store.meta(name);
      const session = createStore(fresh ? createSessionState(asSessionId(`design-${name}`), cwd, projectRoot) : await talk(name));
      const before = session.getState();
      try {
        const { config } = runtime.appStore.getState();
        const provider = runtime.providerRegistry.get(config.providerId);
        let drafted = false;
        const context = {
          provider, appStore: runtime.appStore, sessionStore: session, words: named ? title : undefined, runtimeContext: runtime.runtimeContext,
          services: createToolServices({ askPermission: runtime.services.askPermission, signal }),
          images: runtime.images, contextTokens: runtime.contextTokens, visionModel: runtime.settings.visionModel, toolHooks: runtime.hooks,
          events: { ...events, onToolEnd: (tool, result) => { if (tool === "design_write" && result.status === "completed") drafted = true; events.onToolEnd?.(tool, result); } } satisfies AgentEventSink,
          store, name
        };
        await runDesignTurn({ ...context, text, selected, attached: images });
        // Nur nach einem ganzen Entwurf, nie nach kleinen Änderungen und nicht bei Varianten: Das kostet eine halbe Minute
        if (drafted && !fresh && check !== false && !signal.aborted && (await provider.vision?.(runtime.settings.visionModel ?? config.model)) === true) await runDesignReview(context, () => events.onNotice?.(REVIEWED));
      } finally {
        if (session.getState() !== before) {
          await mkdir(dirname(talkFile(name)), { recursive: true });
          await writeFile(`${talkFile(name)}.tmp`, JSON.stringify(session.getState()), "utf8");
          await rename(`${talkFile(name)}.tmp`, talkFile(name));
        }
      }
    },
    history,
    edit: change,
    async addPicture(name, bytes, selected) {
      const image = await normalizeImage(bytes);
      const place = { op: "picture" as const, width: image.width, height: image.height, at: selected };
      // Erst versuchen: Geht es an dieser Stelle nicht, bleibt keine Datei übrig
      applyOp(await store.read(name), { ...place, src: "bilder/probe" });
      return change(name, { ...place, src: await store.savePicture(name, image.bytes, image.ext) });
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
    async keepVariant(name, title) {
      if (!(await store.read(name))) return false;
      const { variants = [] } = await store.meta(name);
      const version = await store.saveVersion(name);
      await rename(talkFile(name), variantTalk(name, version)).catch(() => { /* ohne Gespräch geht es auch */ });
      // Zwei gleiche Entwürfe sind eine Fassung und damit eine Variante
      if (!variants.some((v) => v.version === version)) await store.setVariants(name, [...variants, { version, title }]);
      await store.clear(name);
      return true;
    },
    async pick(name, version) {
      const { variants } = await store.meta(name);
      if (!variants?.some((v) => v.version === version)) throw new Error("Diese Variante gibt es nicht.");
      await store.restore(name, version);
      await rename(variantTalk(name, version), talkFile(name)).catch(() => { /* gelöscht: Das Gespräch beginnt neu */ });
      await store.setVariants(name, undefined);
      const folder = dirname(talkFile(name));
      const rest = (await readdir(folder).catch(() => [] as string[])).filter((file) => file.startsWith(`${name}.v`) && /^\d+\.json$/.test(file.slice(name.length + 2)));
      await Promise.all(rest.map((file) => rm(join(folder, file), { force: true })));
    },
    async preview(name, mode, version) {
      const html = await store.inline(name, await store.read(name, version));
      const { kind } = await store.meta(name);
      return { html: html && buildPreview(html, mode, crypto.randomUUID(), kind === "logo"), size: kind === "logo" ? logoBox(html) : undefined };
    },
    async export(name, format, width) {
      const html = await store.inline(name, await store.read(name));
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
