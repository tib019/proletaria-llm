import { useCallback, useEffect, useRef, useState } from "react";
import type { ClientMessage, DesignEntry, UiDesign, UiState, UiUpload } from "../state";
import { Chat } from "./Chat";
import type { Draft } from "./Composer";
import { DesignForm } from "./DesignForm";
import { DesignPreview, type Mode, type Selection } from "./DesignPreview";
import { Icon } from "./Icon";
import { formatDate } from "./labels";

type Send = (message: ClientMessage) => void;
/** Vom Server abgelehnt; n steigt, damit dieselbe Ablehnung zweimal wirkt */
export interface Refusal { message: string; text?: string; images?: UiUpload[]; n: number }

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
              <span className="name">{d.title}<small>{d.kind === "app" ? "App" : "Webseite"} · {formatDate(d.updatedAt)}</small></span>
              <span className="value">{d.versions === 1 ? "1 Fassung" : `${d.versions} Fassungen`}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

function usePreview(design: UiDesign, mode: Mode, version: number | null): { html: string; problem: string } {
  const [result, setResult] = useState({ html: "", problem: "" });
  const { name, revision } = design;
  useEffect(() => {
    const stop = new AbortController();
    const query = new URLSearchParams({ name, mode, ...(version === null ? {} : { version: String(version) }) });
    fetch(`/api/design/preview?${query}`, { signal: stop.signal })
      .then(async (r) => { if (!r.ok) throw new Error(await r.text()); setResult({ html: ((await r.json()) as { html: string }).html, problem: "" }); })
      .catch((error: Error) => { if (!stop.signal.aborted) setResult({ html: "", problem: error.message }); });
    return () => stop.abort();
  }, [name, revision, mode, version]);
  return result;
}

async function download(design: UiDesign, format: "html" | "png", width: number): Promise<void> {
  const response = await fetch(`/api/design/export?${new URLSearchParams({ name: design.name, format, width: String(width) })}`);
  if (!response.ok) throw new Error(await response.text());
  const url = URL.createObjectURL(await response.blob());
  const link = Object.assign(document.createElement("a"), { href: url, download: format === "png" ? `${design.name}-${width}.png` : `${design.name}.html` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function Workspace({ state, design, send, online, vision, refusal, locked }: { state: UiState; design: UiDesign; send: Send; online?: boolean; vision?: boolean; refusal?: Refusal; locked?: string }) {
  const [tab, setTab] = useState<"talk" | "preview">("preview");
  const [mode, setMode] = useState<Mode>("bearbeiten");
  const [width, setWidth] = useState<number>(design.kind === "app" ? 390 : 1280);
  const [version, setVersion] = useState<number | null>(null);
  const [selected, setSelected] = useState<Selection | null>(null);
  const [exporting, setExporting] = useState<"html" | "png">();
  const [problem, setProblem] = useState(refusal && refusal.text === undefined ? refusal.message : "");
  const [refused, setRefused] = useState(refusal?.text === undefined ? "" : refusal.message);
  const [draft, setDraft] = useState<Draft>();
  const [views, setViews] = useState<string[]>([]);
  const [part, setPart] = useState<string | null>(null);
  const latest = design.versions.at(-1);
  const old = version !== null && version !== latest;
  // Eine alte Fassung lässt sich ansehen, aber nichts daran wählen: Geändert würde ja die neueste
  const shown: Mode = old ? "ansehen" : mode;
  const preview = usePreview(design, shown, old ? version : null);

  useEffect(() => { setVersion(null); }, [design.revision]);
  const revision = useRef(design.revision);
  useEffect(() => { if (revision.current !== design.revision) { revision.current = design.revision; setProblem(""); setRefused(""); } }, [design.revision]);
  useEffect(() => {
    if (!refusal) return;
    // Schmale Fenster zeigen nur eine Hälfte: Der Grund steht dort, wo geklickt wurde
    if (refusal.text === undefined) { setProblem(refusal.message); return; }
    setRefused(refusal.message);
    setDraft({ text: refusal.text, images: refusal.images, n: refusal.n });
  }, [refusal]);

  const select = useCallback((next: Selection | null) => setSelected(next), []);
  const save = async (format: "html" | "png") => {
    setExporting(format);
    setProblem("");
    try { await download(design, format, width); }
    catch (error) { setProblem((error as Error).message); }
    finally { setExporting(undefined); }
  };
  const talk: UiState = { ...state, items: design.items, running: design.running, question: design.running ? state.question : null, jobs: [], todos: [] };
  const chip = selected && !old && (
    <p className="chosen"><span>gewählt: {selected.label}</span><button className="round" aria-label="Auswahl aufheben" title="Auswahl aufheben" onClick={() => setSelected(null)}><Icon name="cross" /></button></p>
  );

  return (
    <div className="design" data-tab={tab}>
      <header className="design-bar">
        <button className="quiet" onClick={() => send({ type: "design_close" })} disabled={design.running} title="Alle Entwürfe"><Icon name="chevron" className="back" /><span>Entwürfe</span></button>
        <h1 title={design.title}>{design.title}</h1>
        <div className="segments design-tabs" role="group" aria-label="Anzeigen">
          <button aria-pressed={tab === "talk"} onClick={() => setTab("talk")}>Gespräch</button>
          <button aria-pressed={tab === "preview"} onClick={() => setTab("preview")}>Vorschau</button>
        </div>
      </header>
      <div className="design-talk">
        <Chat
          state={talk} send={send} online={online} draft={draft} vision={vision} locked={locked} above={<>{refused && <p className="notice error refused" role="alert">{refused}</p>}{chip}</>}
          intro={<p>Beschreibe, was sich ändern soll. Klickst du in der Vorschau etwas an, geht es nur um dieses Element.</p>}
          placeholder={selected && !old ? "Was soll sich daran ändern?" : "Was soll sich ändern?"}
          onSend={(text, images) => { setRefused(""); send({ type: "design_send", name: design.name, text, ...(selected && !old ? { selected: selected.id } : {}), ...(images.length ? { images } : {}) }); }}
        />
      </div>
      <section className="design-view" aria-label="Vorschau">
        <div className="design-tools">
          <div className="segments" role="group" aria-label="Umgang">
            <button aria-pressed={shown === "bearbeiten"} disabled={old} onClick={() => setMode("bearbeiten")} title="Elemente anklicken und ändern lassen">Bearbeiten</button>
            <button aria-pressed={shown === "ansehen"} onClick={() => setMode("ansehen")} title="Knöpfe und Navigation reagieren">Ansehen</button>
          </div>
          <div className="segments" role="group" aria-label="Breite">
            {WIDTHS.map(([name, value]) => <button key={name} aria-pressed={width === value} onClick={() => setWidth(value)} title={`${value} Pixel`}>{name}</button>)}
          </div>
          <WidthField width={width} onChange={setWidth} />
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
            : <>
              <button disabled={!preview.html || exporting !== undefined} onClick={() => void save("html")} title="Als HTML-Datei speichern">HTML</button>
              <button disabled={!preview.html || exporting !== undefined} onClick={() => void save("png")} title={`Als Bild mit ${width} Pixel Breite speichern`}>{exporting === "png" ? "Bild entsteht …" : "PNG"}</button>
            </>}
        </div>
        {(problem || preview.problem) && <p className="notice error design-problem" role="alert">{problem || preview.problem}</p>}
        <div className="design-canvas">
          {preview.html || design.versions.length > 0
            ? <DesignPreview design={design} html={preview.html} mode={shown} width={width} selected={selected} onSelect={select} view={part} onViews={setViews} />
            : <p className="hint blank">{design.running ? "Der erste Entwurf dauert zwei bis vier Minuten." : "Noch leer. Beschreibe im Gespräch, was entstehen soll."}</p>}
          {design.running && <p className="cover" role="status"><span><span className="pulse" />Wird geändert …</span></p>}
        </div>
      </section>
    </div>
  );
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
