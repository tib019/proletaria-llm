import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { applyEvent, emptyState, type ClientMessage, type SessionSummary, type UiInfo } from "../state";
import { Analysis } from "./Analysis";
import { Chat } from "./Chat";
import type { Draft } from "./Composer";
import { connect } from "./connection";
import { Design, type Refusal } from "./Design";
import { Icon } from "./Icon";
import { Inspector } from "./Inspector";
import { Palette, type PaletteEntry } from "./Palette";
import { Plans } from "./Plans";
import { Settings } from "./Settings";
import { Sidebar, type View } from "./Sidebar";

export function App() {
  const [state, dispatch] = useReducer(applyEvent, undefined, () => emptyState());
  const [online, setOnline] = useState(true);
  const [denied, setDenied] = useState(false);
  const [view, setView] = useState<View>("agent");
  const [analysisSeen, setAnalysisSeen] = useState(false);
  const [designSeen, setDesignSeen] = useState(false);
  const [refusal, setRefusal] = useState<Refusal>();
  const [panel, setPanel] = useState<"left" | "right" | null>(null);
  const [job, setJob] = useState<string>();
  const [searching, setSearching] = useState(false);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [info, setInfo] = useState<UiInfo | null>(null);
  const [draft, setDraft] = useState<Draft>();
  const out = useRef<(message: ClientMessage) => void>(() => undefined);
  const send = useCallback((message: ClientMessage) => out.current(message), []);

  useEffect(() => {
    out.current = connect((event) => {
      if (event.type === "returned") setDraft((old) => ({ text: event.text, images: event.images, n: (old?.n ?? 0) + 1 }));
      else if (event.type === "design_refused") setRefusal((old) => ({ ...event, n: (old?.n ?? 0) + 1 }));
      else {
        if (event.type === "design") setRefusal(undefined);
        dispatch(event);
      }
    }, setOnline);
  }, []);

  const { running, status } = state;
  useEffect(() => {
    const load = async () => {
      const response = await fetch("/api/info").catch(() => undefined);
      // Nach einem Neustart gilt ein neuer Schlüssel; dann hilft kein Warten
      if (response) setDenied(response.status === 401);
      if (response?.ok) setInfo((await response.json()) as UiInfo);
    };
    void load();
  }, [online, status.cwd]);

  // Mit dem letzten Fenster endet das Programm und damit die laufende Arbeit
  const busy = running || (state.analysis?.running ?? false);
  const guard = busy && info?.folders === true;
  useEffect(() => {
    if (!guard) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [guard]);

  useEffect(() => {
    if (!status.sessionId) return;
    void fetch("/api/sessions").then(async (r) => { if (r.ok) setSessions((await r.json()) as SessionSummary[]); }, () => undefined);
  }, [running, status.sessionId, online]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setSearching(true); }
      else if (e.key === "Escape") setPanel(null);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  const openJob = useCallback((id: string | undefined) => { setJob(id); if (id) setPanel("right"); }, []);
  const wide = state.jobs.some((j) => j.id === job);
  const show = useCallback((next: View) => { setView(next); setPanel(null); if (next === "analysis") setAnalysisSeen(true); if (next === "design") setDesignSeen(true); }, []);
  const entries = useMemo((): PaletteEntry[] => {
    const insert = (name: string) => () => { show("agent"); setDraft((old) => ({ text: `/${name} `, n: (old?.n ?? 0) + 1 })); };
    return [
      ...(busy ? [] : [{ id: "new", label: "Neue Sitzung", hint: "", run: () => { send({ type: "new_session" }); show("agent"); } }]),
      ...(info?.folders && !busy ? [{ id: "folder", label: "Anderen Ordner öffnen", hint: "Projekt", run: () => send({ type: "choose_folder" }) }] : []),
      { id: "agent", label: "Agent", hint: "Bereich", run: () => show("agent") },
      { id: "plans", label: "Pläne", hint: "Bereich", run: () => show("plans") },
      { id: "design", label: "Design", hint: "Bereich", run: () => show("design") },
      { id: "analysis", label: "Analyse", hint: "Bereich", run: () => show("analysis") },
      { id: "settings", label: "Einstellungen", hint: "Bereich", run: () => show("settings") },
      ...(busy ? [] : sessions.filter((s) => s.id !== status.sessionId).map((s) => ({ id: `s-${s.id}`, label: s.title, hint: "Sitzung", run: () => { send({ type: "open_session", id: s.id }); show("agent"); } }))),
      ...(info?.commands ?? []).map((c) => ({ id: `c-${c.name}`, label: `/${c.name}`, hint: c.detail, run: insert(c.name) })),
      ...(info?.skills ?? []).map((s) => ({ id: `k-${s.name}`, label: `/${s.name}`, hint: s.detail, run: insert(s.name) }))
    ];
  }, [info, sessions, busy, status.sessionId, send, show]);

  // Arbeitet der Bereich Design, hat der Agent nichts zu melden
  const designing = state.design?.running ?? false;
  const agent = designing ? { ...state, running: false, question: null } : state;
  const progress = state.plan?.running ? { done: state.plan.tasks.filter((t) => t.status === "done").length, total: state.plan.tasks.length } : undefined;

  return (
    <div className="app" data-panel={panel ?? undefined} data-job={(wide && view !== "design") || undefined} data-view={view}>
      {!online && <p className="offline" role="alert">{denied ? "Diese Adresse gilt nicht mehr. Starte ProletariaLLM neu." : "Verbindung unterbrochen, verbinde neu …"}</p>}
      <Sidebar view={view} current={status.sessionId} sessions={sessions} running={busy} plan={progress} folder={info?.folders ? status.cwd : undefined} onView={show} send={send} onSearch={() => { setPanel(null); setSearching(true); }} />
      <main>
        <header className="topbar">
          <button className="round open-left" aria-label="Navigation" aria-expanded={panel === "left"} onClick={() => setPanel(panel === "left" ? null : "left")}><Icon name="menu" /></button>
          <button className="round open-right" aria-label="Änderungen und Aufgaben" aria-expanded={panel === "right"} onClick={() => setPanel(panel === "right" ? null : "right")}><Icon name="panel" /></button>
        </header>
        <div className="view" hidden={view !== "agent"}><Chat state={agent} locked={designing ? "Im Bereich „Design“ läuft gerade ein Auftrag." : undefined} send={send} online={online} draft={draft} vision={info?.vision} onSettings={() => show("settings")} onSearch={() => setSearching(true)} onJob={openJob} /></div>
        {view === "plans" && <div className="view scroll"><Plans key={status.cwd} state={state} send={send} online={online} onAgent={() => show("agent")} /></div>}
        {designSeen && <div className="view" hidden={view !== "design"}><Design onHandover={(text) => { show("agent"); setDraft((old) => ({ text, below: true, n: (old?.n ?? 0) + 1 })); }} key={status.cwd} state={state} send={send} online={online} vision={info?.vision} refusal={refusal} /></div>}
        {analysisSeen && <div className="view scroll" hidden={view !== "analysis"}><Analysis key={status.cwd} state={state} send={send} online={online} /></div>}
        {view === "settings" && <div className="view scroll">{info ? <Settings info={info} status={status} send={send} /> : <p className="hint settings">Lädt …</p>}</div>}
      </main>
      <Inspector state={agent} job={job} onJob={openJob} send={send} />
      {panel && <button className="backdrop" aria-label="Schließen" onClick={() => setPanel(null)} />}
      {searching && <Palette entries={entries} onClose={() => setSearching(false)} />}
    </div>
  );
}
