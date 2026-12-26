import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { MAX_ANALYSIS_CHARS, MIN_ANALYSIS_CHARS, type ClientMessage, type UiAnalysis, type UiNarrative, type UiState } from "../state";
import { ArticleList, Clusters, Sources, Topics, useDatabase } from "./Archive";
import { certainty, formatDuration } from "./labels";
import { NetworkView } from "./Network";

type Send = (message: ClientMessage) => void;

const TABS = [["check", "Text prüfen"], ["topics", "Themen"], ["network", "Netzwerk"], ["clusters", "Cluster"], ["sources", "Quellen"]] as const;
type Tab = (typeof TABS)[number][0];

function Narrative({ narrative: n }: { narrative: UiNarrative }) {
  return (
    <article className="narrative">
      <header><h3>{n.label}</h3><span className="hint">{n.confidence === null ? "Modell: ohne Angabe" : `Modell ist sich ${certainty(n.confidence)}`}</span></header>
      {n.evidence && <p>{n.evidence}</p>}
      {n.counter && (
        <details open>
          <summary>Gegennarrativ</summary>
          <div>
            <p>{n.counter.text}</p>
            {n.counter.facts.length > 0 && <ul>{n.counter.facts.map((fact, i) => <li key={i}>{fact}</li>)}</ul>}
            {n.counter.claimed.length > 0 && <><h4>Vom Modell genannt, ungeprüft</h4><ul>{n.counter.claimed.map((source, i) => <li key={i}>{source}</li>)}</ul></>}
            {n.counter.archive.length > 0 && <><h4>Ähnliche Artikel aus dem Archiv</h4><ArticleList articles={n.counter.archive} /></>}
          </div>
        </details>
      )}
    </article>
  );
}

const Chips = ({ title, items }: { title: string; items: string[] }) => (items.length ? <div className="chips"><h3>{title}</h3><ul>{items.map((item, i) => <li key={i}>{item}</li>)}</ul></div> : null);

function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  return <>{formatDuration(Math.max(0, Math.round((now - since) / 1000)))}</>;
}

function Result({ analysis: a }: { analysis: UiAnalysis }) {
  return (
    <section className="result">
      {a.outcome === "stopped" && <p className="report" role="status">Angehalten. Was bis dahin gefunden wurde, steht hier.</p>}
      {a.error && <p className="report failed" role="alert">{a.error}</p>}
      {a.raw && <details><summary>Antwort des Modells</summary><pre>{a.raw}</pre></details>}
      {a.outcome === "done" && a.narratives.length === 0 && <p>Keine Narrative gefunden.</p>}
      {a.narratives.map((n, i) => <Narrative key={i} narrative={n} />)}
      <Chips title="Warnzeichen" items={a.redFlags} />
      <Chips title="Deutungsrahmen" items={a.frames} />
      <Chips title="Themen" items={a.topics} />
      {a.sentiment && <p className="hint">Grundton: {a.sentiment}</p>}
      {a.outcome === "done" && <p className="hint">Das ist die Einschätzung eines Sprachmodells, kein Faktencheck. Sie bleibt bis zur nächsten Prüfung oder bis du das Programm beendest.</p>}
    </section>
  );
}

export function TextCheck({ analysis, blocked, send }: { analysis: UiAnalysis | null; blocked?: string; send: Send }) {
  const [text, setText] = useState(analysis?.text ?? "");
  const [counter, setCounter] = useState(false);
  const [stopping, setStopping] = useState(false);
  const running = analysis?.running ?? false;
  useEffect(() => { if (!running) setStopping(false); }, [running]);
  const length = text.trim().length;
  const reason = blocked ?? (text.length > MAX_ANALYSIS_CHARS ? `Zu lang, höchstens ${MAX_ANALYSIS_CHARS} Zeichen.` : length > 0 && length < MIN_ANALYSIS_CHARS ? `Noch zu kurz, mindestens ${MIN_ANALYSIS_CHARS} Zeichen.` : "");
  return (
    <>
      <form className="check" onSubmit={(e) => { e.preventDefault(); send({ type: "analyze", text, counter }); }}>
        <textarea aria-label="Text zum Prüfen" placeholder="Artikel, Beitrag oder Rede einfügen" rows={8} value={text} disabled={running} onChange={(e) => setText(e.target.value)} />
        <p className="hint"><span role="status">{reason}</span><span className="value">{text.length} von {MAX_ANALYSIS_CHARS}</span></p>
        <div className="actions">
          <label><input type="checkbox" checked={counter} disabled={running} onChange={(e) => setCounter(e.target.checked)} />Gegennarrative dazu (dauert länger)</label>
          {running && analysis
            ? <><span className="hint progress"><span className="pulse" />{analysis.phase === "gegennarrative" ? "Schreibt Gegennarrative" : "Sucht Narrative"} · <Elapsed since={analysis.startedAt} /></span><button type="button" disabled={stopping} onClick={() => { setStopping(true); send({ type: "stop" }); }}>{stopping ? "Hält an …" : "Anhalten"}</button></>
            : <button className="primary" disabled={Boolean(reason) || length === 0}>Prüfen</button>}
        </div>
      </form>
      {analysis && <Result analysis={analysis} />}
    </>
  );
}

export function Analysis({ state, send, online }: { state: UiState; send: Send; online: boolean }) {
  const [tab, setTab] = useState<Tab>("check");
  const [topic, setTopic] = useState("");
  const [round, setRound] = useState(0);
  const tabs = useRef<HTMLDivElement>(null);
  const database = useDatabase(state, send);
  const blocked = online ? (state.running ? "Der Agent arbeitet noch." : undefined) : "Keine Verbindung.";

  const onKey = (e: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = (TABS.findIndex(([id]) => id === tab) + step + TABS.length) % TABS.length;
    setTab(TABS[next]![0]);
    (tabs.current?.children[next] as HTMLElement | undefined)?.focus();
  };

  return (
    <div className="settings analysis">
      <header>
        <h1>Analyse</h1>
        {tab !== "check" && <button className="quiet" onClick={() => setRound((n) => n + 1)}>Aktualisieren</button>}
      </header>
      <div className="tabs" role="tablist" aria-label="Analyse" ref={tabs} onKeyDown={onKey}>
        {TABS.map(([id, label]) => <button key={id} id={`tab-${id}`} role="tab" aria-selected={tab === id} aria-controls="analysis-panel" tabIndex={tab === id ? 0 : -1} onClick={() => setTab(id)}>{label}</button>)}
      </div>
      <div className="panel" id="analysis-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {/* bleibt bestehen, damit eingegebener Text den Wechsel übersteht */}
        <div className="panel" hidden={tab !== "check"}><TextCheck analysis={state.analysis} blocked={blocked} send={send} /></div>
        {tab === "topics" && <Topics key={round} database={database} selected={topic} onSelect={setTopic} />}
        {tab === "network" && <NetworkView key={round} database={database} onTopic={(id) => { setTopic(id); setTab("topics"); }} />}
        {tab === "clusters" && <Clusters key={round} database={database} />}
        {tab === "sources" && <Sources key={round} database={database} />}
      </div>
    </div>
  );
}
