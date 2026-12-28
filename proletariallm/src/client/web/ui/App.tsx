import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { applyEvent, emptyState, type ClientMessage, type ProjectSummary, type UiInfo } from "../state";
import { applyFirma, isFirmaEvent, waitingForUser, type FirmaMessage, type FirmaState } from "../firma-state";
import { Analysis } from "./Analysis";
import { Chat } from "./Chat";
import type { Draft } from "./Composer";
import { connect } from "./connection";
import { Design, type Refusal } from "./Design";
import { Firma, hasActiveOrder } from "./Firma";
import { Icon } from "./Icon";
import { Inspector } from "./Inspector";
import { Palette, type PaletteEntry } from "./Palette";
import { Plans } from "./Plans";
import { Settings } from "./Settings";
import { folderName } from "./Sessions";
import { Sidebar, type View } from "./Sidebar";

export function App() {
  const [state, dispatch] = useReducer(applyEvent, undefined, () => emptyState());
  const [online, setOnline] = useState(true);
  const [denied, setDenied] = useState(false);
  const [view, setView] = useState<View>("agent");
  const [analysisSeen, setAnalysisSeen] = useState(false);
  const [designSeen, setDesignSeen] = useState(false);
  const [firmaSeen, setFirmaSeen] = useState(false);
  const [refusal, setRefusal] = useState<Refusal>();
  const [panel, setPanel] = useState<"left" | "right" | null>(null);
  const [job, setJob] = useState<string>();
  /** Vorbelegung der Suche; null: zu */
  const [searching, setSearching] = useState<string | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  /** steigt, wenn ein Chat umbenannt oder gelöscht wurde */
  const [changes, setChanges] = useState(0);
  const [firma, setFirma] = useState<FirmaState | null>(null);
  const [firmaError, setFirmaError] = useState("");
  /** abgelehnte Nachricht, damit ihr Text nicht verloren geht */
  const [returned, setReturned] = useState<FirmaMessage>();
  const [info, setInfo] = useState<UiInfo | null>(null);
  const [draft, setDraft] = useState<Draft>();
  const out = useRef<(message: ClientMessage | FirmaMessage) => void>(() => undefined);
  const send = useCallback((message: ClientMessage) => out.current(message), []);
  const sendFirma = useCallback((message: FirmaMessage) => {
    setFirmaError("");
    setReturned((old) => (old?.type === message.type ? undefined : old));
    out.current(message);
  }, []);

  useEffect(() => {
    out.current = connect((event) => {
      if (isFirmaEvent(event)) {
        if (event.type === "firma_refused") { setFirmaError(event.message); setReturned(event.request); }
        else setFirma((old) => applyFirma(old, event));
      } else if (event.type === "returned") setDraft((old) => ({ text: event.text, images: event.images, n: (old?.n ?? 0) + 1 }));
      else if (event.type === "design_refused") setRefusal((old) => ({ ...event, n: (old?.n ?? 0) + 1 }));
      else {
        if (event.type === "design") setRefusal(undefined);
        if (event.type === "sessions_changed") setChanges((n) => n + 1);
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
  }, [online, status.cwd, changes]);

  // Mit dem letzten Fenster endet das Programm und damit die laufende Arbeit
  const busy = running || (state.analysis?.running ?? false);
  const guard = (busy || hasActiveOrder(firma)) && info?.folders === true;
  useEffect(() => {
    if (!guard) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [guard]);

  useEffect(() => {
    if (!status.sessionId) return;
    void fetch("/api/projects").then(async (r) => { if (r.ok) setProjects((await r.json()) as ProjectSummary[]); }, () => undefined);
  }, [running, status.sessionId, status.cwd, online, changes]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setSearching(""); }
      else if (e.key === "Escape") setPanel(null);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  const openJob = useCallback((id: string | undefined) => { setJob(id); if (id) setPanel("right"); }, []);
  const wide = state.jobs.some((j) => j.id === job);
  const show = useCallback((next: View) => { setView(next); setPanel(null); if (next === "analysis") setAnalysisSeen(true); if (next === "design") setDesignSeen(true); if (next === "firma") setFirmaSeen(true); }, []);
  const entries = useMemo((): PaletteEntry[] => {
    const insert = (name: string) => () => { show("agent"); setDraft((old) => ({ text: `/${name} `, keep: true, n: (old?.n ?? 0) + 1 })); };
    return [
      ...(busy ? [] : [{ id: "new", label: "Neue Sitzung", hint: "", run: () => { send({ type: "new_session" }); show("agent"); } }]),
      ...(info?.folders && !busy ? [{ id: "folder", label: "Anderen Ordner öffnen", hint: "Projekt", run: () => send({ type: "choose_folder" }) }] : []),
      { id: "agent", label: "Agent", hint: "Bereich", run: () => show("agent") },
      { id: "plans", label: "Pläne", hint: "Bereich", run: () => show("plans") },
      { id: "design", label: "Design", hint: "Bereich", run: () => show("design") },
      { id: "analysis", label: "Analyse", hint: "Bereich", run: () => show("analysis") },
      ...(info?.firma ? [{ id: "firma", label: "Firma", hint: "Bereich", run: () => show("firma") }] : []),
      { id: "settings", label: "Einstellungen", hint: "Bereich", run: () => show("settings") },
      ...(busy ? [] : projects.flatMap(({ folder, sessions }) => sessions.filter((s) => s.id !== status.sessionId).map((s) => ({ id: `s-${s.id}`, label: s.title, hint: folder === status.cwd ? "Chat" : `Chat in ${folderName(folder)}`, run: () => { send({ type: "open_session", id: s.id, folder }); show("agent"); } })))),
      ...(info?.commands ?? []).map((c) => ({ id: `c-${c.name}`, label: `/${c.name}`, hint: c.detail, run: insert(c.name) })),
      ...(info?.skills ?? []).map((s) => ({ id: `k-${s.name}`, label: `/${s.name}`, hint: s.detail, run: insert(s.name) }))
    ];
  }, [info, projects, busy, status.sessionId, status.cwd, send, show]);

  // Arbeitet der Bereich Design, hat der Agent nichts zu melden
  const designing = state.design?.running ?? false;
  const agent = designing ? { ...state, running: false, question: null } : state;
  const progress = state.plan?.running ? { done: state.plan.tasks.filter((t) => t.status === "done").length, total: state.plan.tasks.length } : undefined;

  return (
    <div className="app" data-panel={panel ?? undefined} data-job={(wide && view !== "design") || undefined} data-view={view}>
      {!online && <p className="offline" role="alert">{denied ? "Diese Adresse gilt nicht mehr. Starte ProletariaLLM neu." : "Verbindung unterbrochen, verbinde neu …"}</p>}
      <Sidebar view={view} current={status.sessionId} projects={projects} open={status.cwd} running={busy} plan={progress} folder={info?.folders ? status.cwd : undefined} firma={info?.firma && { calls: waitingForUser(firma) }} onView={show} send={send} onSearch={() => { setPanel(null); setSearching(""); }} />
      <main>
        <header className="topbar">
          <button className="round open-left" aria-label="Navigation" aria-expanded={panel === "left"} onClick={() => setPanel(panel === "left" ? null : "left")}><Icon name="menu" /></button>
          <button className="round open-right" aria-label="Änderungen und Aufgaben" aria-expanded={panel === "right"} onClick={() => setPanel(panel === "right" ? null : "right")}><Icon name="panel" /></button>
        </header>
        <div className="view" hidden={view !== "agent"}><Chat state={agent} locked={designing ? "Im Bereich „Design“ läuft gerade ein Auftrag." : undefined} send={send} online={online} draft={draft} vision={info?.vision} info={info} onSettings={() => show("settings")} onSearch={(initial) => setSearching(initial ?? "")} onJob={openJob} /></div>
        {view === "plans" && <div className="view scroll"><Plans key={status.cwd} state={state} send={send} online={online} onAgent={() => show("agent")} /></div>}
        {designSeen && <div className="view" hidden={view !== "design"}><Design onHandover={(text) => { show("agent"); setDraft((old) => ({ text, below: true, n: (old?.n ?? 0) + 1 })); }} key={status.cwd} state={state} send={send} online={online} vision={info?.vision} refusal={refusal} /></div>}
        {analysisSeen && <div className="view scroll" hidden={view !== "analysis"}><Analysis key={status.cwd} state={state} send={send} online={online} /></div>}
        {firmaSeen && <div className="view scroll" hidden={view !== "firma"}><Firma state={firma} hint={info?.firma?.hinweis} error={firmaError} returned={returned} online={online} send={sendFirma} onDismiss={() => setFirmaError("")} onRestored={() => setReturned(undefined)} /></div>}
        {view === "settings" && <div className="view scroll">{info ? <Settings info={info} status={status} send={send} /> : <p className="hint settings">Lädt …</p>}</div>}
      </main>
      <Inspector state={agent} job={job} onJob={openJob} send={send} />
      {panel && <button className="backdrop" aria-label="Schließen" onClick={() => setPanel(null)} />}
      {searching !== null && <Palette entries={entries} initial={searching} onClose={() => setSearching(null)} />}
    </div>
  );
}
