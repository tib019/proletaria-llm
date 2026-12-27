import { useCallback, useEffect, useRef, useState } from "react";
import type { CanvasCommand } from "@/core/design/canvas";
import type { ClientMessage, DesignEntry, UiDesign, UiState, UiUpload } from "../state";
import { Chat } from "./Chat";
import type { Draft } from "./Composer";
import { DesignForm } from "./DesignForm";
import { DesignPreview, type Mode, type Page, type Selection } from "./DesignPreview";
import { DesignProps } from "./DesignProps";
import { DesignVariants } from "./DesignVariants";
import { exportFormats } from "@/core/design/formats";
import { ExportMenu, type ExportChoice } from "./ExportMenu";
import { Icon } from "./Icon";
import { formatDate } from "./labels";

type Send = (message: ClientMessage) => void;
/** Vom Server abgelehnt; n steigt, damit dieselbe Ablehnung zweimal wirkt */
export interface Refusal { message: string; text?: string; images?: UiUpload[]; n: number }

const SHAPES = [["text", "Text", 80, 46], ["rechteck", "Rechteck", 240, 240], ["kreis", "Kreis", 240, 240]] as const;
const LOGO_EDGE = 800;
const WIDTHS = [["Handy", 390], ["Tablet", 768], ["Desktop", 1280]] as const;
const MIN_WIDTH = 320;
const MAX_WIDTH = 1920;
const BUSY = "Gerade arbeitet ein anderer Bereich. Danach geht es hier weiter.";

function useDesigns(reload: string): { designs?: DesignEntry[]; problem: string } {
  const [designs, setDesigns] = useState<DesignEntry[]>();
  const [problem, setProblem] = useState("");
  useEffect(() => {
    fetch("/api/designs").then(async (r) => { if (!r.ok) throw new Error(await r.text()); setDesigns((await r.json()) as DesignEntry[]); setProblem(""); })
      .catch(() => setProblem("Die Liste der Entwürfe ließ sich nicht laden."));
  }, [reload]);
  return { designs, problem };
}

function Start({ state, send, locked, vision, problem }: { state: UiState; send: Send; locked?: string; vision?: boolean; problem?: string }) {
  const { designs, problem: failed } = useDesigns(state.status.cwd);
  return (
    <div className="settings design-start">
      <section>
        <h1>Neuer Entwurf</h1>
        <DesignForm send={send} locked={locked} vision={vision} />
        {problem && <p className="notice error" role="alert">{problem}</p>}
      </section>
      <section>
        <h2>Entwürfe in diesem Ordner</h2>
        {failed && <p className="hint" role="alert">{failed}</p>}
        {designs?.length === 0 && <p className="hint">Noch keine. Entwürfe liegen im Projekt unter <span className="path">design/</span>.</p>}
        <div className="plan-list">
          {designs?.map((d) => (
            <button key={d.name} onClick={() => send({ type: "design_open", name: d.name })}>
              <span className="name">{d.title}<small>{{ app: "App", webseite: "Webseite", canvas: "Canvas", logo: "Logo" }[d.kind]} · {formatDate(d.updatedAt)}</small></span>
              <span className="value">{d.versions === 1 ? "1 Fassung" : `${d.versions} Fassungen`}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

/** again steigt, wenn der Rahmen etwas zeigt, das abgelehnt wurde */
function usePreview(design: UiDesign, mode: Mode, version: number | null, again: number): { page: Page; problem: string } {
  const [result, setResult] = useState<{ page: Page; problem: string }>({ page: { html: "", mode }, problem: "" });
  const { name, revision } = design;
  useEffect(() => {
    const stop = new AbortController();
    const query = new URLSearchParams({ name, mode, ...(version === null ? {} : { version: String(version) }) });
    fetch(`/api/design/preview?${query}`, { signal: stop.signal })
      .then(async (r) => { if (!r.ok) throw new Error(await r.text()); setResult({ page: { ...((await r.json()) as Omit<Page, "mode">), mode }, problem: "" }); })
      .catch((error: Error) => { if (!stop.signal.aborted) setResult({ page: { html: "", mode }, problem: error.message }); });
    return () => stop.abort();
  }, [name, revision, mode, version, again]);
  return result;
}

/** Was sich speichern lässt, mit Hinweis, wo es sonst eine Überraschung gäbe */
export function exportChoices(kind: UiDesign["kind"], width: number, hasText: boolean): ExportChoice[] {
  return exportFormats(kind).flatMap((format): ExportChoice[] => {
    if (format === "png" && kind === "logo") return [512, 1024].map((side) => ({ format, width: side, label: `PNG ${side}`, hint: "Bild mit durchsichtigem Grund" }));
    const hint = { html: "eine Datei, überall zu öffnen", png: kind === "canvas" ? "Bild in voller Größe" : `Bild, ${width} Pixel breit`, pdf: { webseite: "A4 zum Drucken", app: "eine Seite je Ansicht", canvas: "eine Seite in voller Größe", logo: "" }[kind], svg: hasText ? "Enthält Schrift. Für andere Rechner lieber PNG." : "verlustfrei in jeder Größe", ico: "Symbol für Programme und Webseiten" }[format];
    return [{ format, width, label: format.toUpperCase(), hint }];
  });
}

async function download(design: UiDesign, { format, width = 1280 }: ExportChoice): Promise<void> {
  const response = await fetch(`/api/design/export?${new URLSearchParams({ name: design.name, format, width: String(width) })}`);
  if (!response.ok) throw new Error(await response.text());
  const url = URL.createObjectURL(await response.blob());
  const link = Object.assign(document.createElement("a"), { href: url, download: /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "")?.[1] ?? `${design.name}.${format}` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function Workspace({ state, design, send, online, vision, refusal, locked }: { state: UiState; design: UiDesign; send: Send; online?: boolean; vision?: boolean; refusal?: Refusal; locked?: string }) {
  const [tab, setTab] = useState<"talk" | "preview">("preview");
  const [mode, setMode] = useState<Mode>("bearbeiten");
  const [width, setWidth] = useState<number>(design.size?.width ?? (design.kind === "app" ? 390 : 1280));
  const [version, setVersion] = useState<number | null>(null);
  const [selected, setSelected] = useState<Selection | null>(null);
  const [exporting, setExporting] = useState(false);
  const [dark, setDark] = useState(false);
  const [problem, setProblem] = useState(refusal && refusal.text === undefined ? refusal.message : "");
  const [refused, setRefused] = useState(refusal?.text === undefined ? "" : refusal.message);
  const [draft, setDraft] = useState<Draft>();
  const [views, setViews] = useState<string[]>([]);
  const [part, setPart] = useState<string | null>(null);
  const latest = design.versions.at(-1);
  const old = version !== null && version !== latest;
  // Eine alte Fassung lässt sich ansehen, aber nichts daran wählen: Geändert würde ja die neueste
  const shown: Mode = old ? "ansehen" : mode;
  const [again, setAgain] = useState(0);
  const { page, problem: failed } = usePreview(design, shown, old ? version : null, again);
  const control = useRef<((command: CanvasCommand) => void) | null>(null);
  const byHand = (op: unknown) => { setProblem(""); send({ type: "design_edit_by_hand", name: design.name, op }); };
  const step = (direction: "undo" | "redo") => { if (design.history[direction] && !design.running) send({ type: "design_step_by_hand", name: design.name, direction }); };
  const { size } = design;
  const logo = design.kind === "logo";
  // Ein Logo hat eigene Einheiten; gezeigt wird es immer gleich groß
  const board = logo ? { width: Math.round((LOGO_EDGE * (page.size?.width ?? 1)) / Math.max(page.size?.width ?? 1, page.size?.height ?? 1)), height: Math.round((LOGO_EDGE * (page.size?.height ?? 1)) / Math.max(page.size?.width ?? 1, page.size?.height ?? 1)) } : size;
  const free = size !== undefined;

  useEffect(() => { setVersion(null); }, [design.revision]);
  const revision = useRef(design.revision);
  useEffect(() => { if (revision.current !== design.revision) { revision.current = design.revision; setProblem(""); setRefused(""); } }, [design.revision]);
  useEffect(() => {
    if (!refusal) return;
    // Schmale Fenster zeigen nur eine Hälfte: Der Grund steht dort, wo geklickt wurde
    if (refusal.text === undefined) { setProblem(refusal.message); setAgain((n) => n + 1); return; }
    setRefused(refusal.message);
    setDraft({ text: refusal.text, images: refusal.images, n: refusal.n });
  }, [refusal]);

  const select = useCallback((next: Selection | null) => setSelected(next), []);
  const save = async (choice: ExportChoice) => {
    setExporting(true);
    setProblem("");
    try { await download(design, choice); }
    catch (error) { setProblem((error as Error).message); }
    finally { setExporting(false); }
  };
  const talk: UiState = { ...state, items: design.items, running: design.running, question: design.running ? state.question : null, jobs: [], todos: [] };
  const chip = selected && !old && (
    <p className="chosen"><span>gewählt: {selected.label}</span><button className="round" aria-label="Auswahl aufheben" title="Auswahl aufheben" onClick={() => setSelected(null)}><Icon name="cross" /></button></p>
  );

  return (
    <div
      className="design" data-tab={tab}
      onKeyDown={(e) => {
        const typing = e.target instanceof HTMLTextAreaElement || (e.target instanceof HTMLInputElement && e.target.type !== "color");
        const key = e.key.toLowerCase();
        if (typing || !(e.ctrlKey || e.metaKey) || e.altKey || (key !== "z" && key !== "y")) return;
        e.preventDefault();
        step(key === "y" || e.shiftKey ? "redo" : "undo");
      }}
    >
      <header className="design-bar">
        <button className="quiet" onClick={() => send({ type: "design_close" })} disabled={design.running} title="Alle Entwürfe"><Icon name="chevron" className="back" /><span>Entwürfe</span></button>
        <h1 title={design.title}>{design.title}</h1>
        <div className="design-steps">
          <button className="round quiet" aria-label="Rückgängig" title="Rückgängig (Strg + Z)" disabled={!design.history.undo || design.running} onClick={() => step("undo")}><Icon name="undo" /></button>
          <button className="round quiet" aria-label="Wiederholen" title="Wiederholen (Strg + Y)" disabled={!design.history.redo || design.running} onClick={() => step("redo")}><Icon name="redo" /></button>
        </div>
        <div className="segments design-tabs" role="group" aria-label="Anzeigen">
          <button aria-pressed={tab === "talk"} onClick={() => setTab("talk")}>Gespräch</button>
          <button aria-pressed={tab === "preview"} onClick={() => setTab("preview")}>Vorschau</button>
        </div>
      </header>
      <div className="design-talk">
        <Chat
          state={talk} send={send} online={online} draft={draft} vision={vision} locked={design.variants && !design.running ? "Nimm erst eine Variante." : locked} above={<>{refused && <p className="notice error refused" role="alert">{refused}</p>}{chip}</>}
          intro={<p>Beschreibe, was sich ändern soll. Klickst du in der Vorschau etwas an, geht es nur um dieses Element.</p>}
          placeholder={selected && !old ? "Was soll sich daran ändern?" : "Was soll sich ändern?"}
          onSend={(text, images) => { setRefused(""); send({ type: "design_send", name: design.name, text, ...(selected && !old ? { selected: selected.id } : {}), ...(images.length ? { images } : {}) }); }}
        />
      </div>
      {design.variants ? <DesignVariants design={design} busy={state.running} problem={problem} send={(message) => { setProblem(""); send(message); }} /> : <section className="design-view" aria-label="Vorschau">
        <div className="design-tools">
          <div className="segments" role="group" aria-label="Umgang">
            <button aria-pressed={shown === "bearbeiten"} disabled={old} onClick={() => setMode("bearbeiten")} title="Elemente anklicken und ändern lassen">Bearbeiten</button>
            <button aria-pressed={shown === "ansehen"} onClick={() => setMode("ansehen")} title="Knöpfe und Navigation reagieren">Ansehen</button>
          </div>
          {logo ? <>
            <div className="segments" role="group" aria-label="Grund">
              <button aria-pressed={!dark} onClick={() => setDark(false)}>Hell</button>
              <button aria-pressed={dark} onClick={() => setDark(true)}>Dunkel</button>
            </div>
            {page.html && page.size && <span className="tiny" data-dark={dark || undefined} title="So wirkt es in 32 Pixeln"><LogoTiny page={page} /></span>}
          </> : size ? <>
            <span className="hint size">{size.width} × {size.height}</span>
            {shown === "bearbeiten" && <div className="segments" role="group" aria-label="Einfügen">
              {SHAPES.map(([shape, name, w, h]) => <button key={shape} disabled={design.running || !page.html} title={`${name} einfügen`} onClick={() => byHand({ op: "add", shape, left: Math.max(0, Math.round((size.width - w) / 2)), top: Math.max(0, Math.round((size.height - h) / 2)) })}>{name}</button>)}
            </div>}
          </> : <>
          <div className="segments" role="group" aria-label="Breite">
            {WIDTHS.map(([name, value]) => <button key={name} aria-pressed={width === value} onClick={() => setWidth(value)} title={`${value} Pixel`}>{name}</button>)}
          </div>
          <WidthField width={width} onChange={setWidth} />
          </>}
          {shown === "bearbeiten" && views.length > 1 && (
            <select className="part" aria-label="Ansicht" title="Welche Ansicht der App du bearbeitest" value={part !== null && views.includes(part) ? part : views[0]} onChange={(e) => setPart(e.target.value)}>
              {views.map((name) => <option key={name}>{name}</option>)}
            </select>
          )}
          <span className="space" />
          {design.versions.length > 0 && (
            <select aria-label="Fassung" title="Die oberste ist die neueste" value={version ?? latest} disabled={design.running} onChange={(e) => setVersion(Number(e.target.value))}>
              {design.versions.toReversed().map((v) => <option key={v} value={v}>Fassung {v}</option>)}
            </select>
          )}
          {old
            ? <button className="primary" disabled={state.running} onClick={() => send({ type: "design_restore", name: design.name, version: version! })}>Zurückholen</button>
            : <ExportMenu choices={exportChoices(design.kind, width, /<text[\s>]/i.test(page.html))} busy={exporting ? "Entsteht …" : undefined} disabled={!page.html} onChoose={(choice) => void save(choice)} />}
        </div>
        {(problem || failed) && <p className="notice error design-problem" role="alert">{problem || failed}</p>}
        <div className="design-canvas" data-dark={(logo && dark) || undefined}>
          {page.html || design.versions.length > 0
            ? <DesignPreview design={design} page={page} width={board?.width ?? width} fixed={board?.height} free={free} selected={selected} onSelect={select} view={part} onViews={setViews} onOp={byHand} onStep={step} control={control} />
            : <p className="hint blank">{design.running ? "Der erste Entwurf dauert zwei bis vier Minuten." : "Noch leer. Beschreibe im Gespräch, was entstehen soll."}</p>}
          {design.running && <p className="cover" role="status"><span><span className="pulse" />Wird geändert …</span></p>}
        </div>
        {shown === "bearbeiten" && (
          <aside className="design-props" aria-label="Eigenschaften" data-empty={!selected || undefined}>
            {selected
              ? <DesignProps key={selected.id} id={selected.id} label={selected.label} inspect={selected.inspect} free={free} disabled={design.running} refused={again} onOp={byHand} onTry={(set) => control.current?.({ type: "try", id: selected.id, set })} />
              : <p className="hint">Klick etwas an, um es zu ändern. Doppelklick auf Text zum Tippen, Ziehen zum Verschieben.</p>}
          </aside>
        )}
      </section>}
    </div>
  );
}

/** Klein geht viel verloren; das soll man beim Entwerfen immer mit sehen */
function LogoTiny({ page }: { page: Page }) {
  const { width, height } = page.size!;
  const scale = 32 / Math.max(width, height);
  return <iframe title="Logo in 32 Pixeln" aria-hidden inert tabIndex={-1} sandbox="allow-scripts" srcDoc={page.html} style={{ width, height, scale: String(scale), marginRight: width * (scale - 1), marginBottom: height * (scale - 1) }} />;
}

/** Erst mit Enter oder beim Verlassen übernehmen, sonst springt die Vorschau bei jeder Ziffer */
function WidthField({ width, onChange }: { width: number; onChange: (width: number) => void }) {
  const [text, setText] = useState(String(width));
  useEffect(() => setText(String(width)), [width]);
  const apply = () => {
    const value = Math.round(Number(text));
    const next = Number.isFinite(value) && value > 0 ? Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, value)) : width;
    setText(String(next));
    onChange(next);
  };
  return <label className="width"><input inputMode="numeric" aria-label="Breite in Pixeln" value={text} onChange={(e) => setText(e.target.value)} onBlur={apply} onKeyDown={(e) => { if (e.key === "Enter") apply(); }} /> px</label>;
}

export function Design({ state, send, online, vision, refusal }: { state: UiState; send: Send; online?: boolean; vision?: boolean; refusal?: Refusal }) {
  const { design } = state;
  const locked = (state.running && !design?.running) || state.analysis?.running ? BUSY : undefined;
  if (!design) return <div className="design-scroll"><Start state={state} send={send} locked={locked} vision={vision} problem={refusal?.message} /></div>;
  return <Workspace key={design.name} state={state} design={design} send={send} online={online} vision={vision} refusal={refusal} locked={locked} />;
}
