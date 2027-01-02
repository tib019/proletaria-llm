import { useEffect, useState } from "react";
import type { PlanOverview, PlanSummary } from "@/core/plan/overview";
import { planSteps, type ClientMessage, type UiPlanRun, type UiPlanTask, type UiState } from "../state";
import { Icon, type IconName } from "./Icon";
import { formatDuration, phaseLabel, PLAN_STATUS_LABELS } from "./labels";
import { ToolStep } from "./ToolStep";

type Send = (message: ClientMessage) => void;
type Status = UiPlanTask["status"];
const MAX_FIXES = 2;
const MARKS: Partial<Record<Status, IconName>> = { done: "check", failed: "cross", stopped: "block" };

export function PlanList({ plans, current, onSelect }: { plans: PlanSummary[]; current: string; onSelect: (file: string) => void }) {
  if (plans.length === 0) return <p className="hint">Keine Pläne in diesem Ordner. Ein Plan ist eine Markdown-Datei mit Aufgaben wie „# T01 – Titel“.</p>;
  return (
    <div className="plan-list">
      {plans.map((p) => (
        <button key={p.file} aria-current={p.file === current ? "true" : undefined} onClick={() => onSelect(p.file)}>
          <span className="name">{p.title}<small className="path">{p.file}</small></span>
          <span className="value">{p.committed === p.tasks ? "fertig" : `${p.committed} von ${p.tasks} erledigt`}</span>
        </button>
      ))}
    </div>
  );
}

function Task({ task, run, state }: { task: PlanOverview["tasks"][number]; run?: UiPlanTask; state: UiState }) {
  // Hunderte Schritte je Aufgabe: erst zeichnen, wenn jemand hinsieht
  const [open, setOpen] = useState(false);
  const status: Status = task.committed ? "done" : run?.status ?? "open";
  const steps = open && run ? planSteps(state, task.id) : [];
  const fix = run && run.attempt > 0 ? `Korrektur ${run.attempt} von ${MAX_FIXES}` : "";
  const info = status === "running" && run?.phase ? [phaseLabel(run.phase), fix] : [run && run.seconds !== null ? formatDuration(run.seconds) : "", status === "failed" || status === "stopped" ? PLAN_STATUS_LABELS[status] : ""];
  return (
    <details className={`task ${status}`} onToggle={(e) => { if (e.target === e.currentTarget) setOpen(e.currentTarget.open); }}>
      <summary>
        {status === "running" ? <span className="pulse" /> : status === "open" ? <span className="ring" /> : <Icon name={MARKS[status]!} />}
        <span className="visually-hidden">{PLAN_STATUS_LABELS[status]}</span>
        <span className="id">{task.id}</span>
        <span className="name">{task.title}</span>
        <span className="info">{info.filter(Boolean).join(" · ")}{run?.commit && <code>{run.commit}</code>}</span>
        <Icon name="chevron" className="chevron" />
      </summary>
      <div className="detail">
        {run?.problems.map((text, i) => <section key={i}><h3>Beanstandung {i + 1}</h3><pre>{text}</pre></section>)}
        {steps.length > 0
          ? <div className="steps">{steps.map((item) => <ToolStep key={item.id} item={{ ...item, name: item.name.slice(task.id.length + 1) }} cwd={state.status.cwd} />)}</div>
          : <p className="hint">{task.files.length ? <>Dateien: <span className="path">{task.files.join(", ")}</span></> : "Diese Aufgabe nennt keine Dateien."}</p>}
      </div>
    </details>
  );
}

/** Von/Bis für den Server; ohne Angabe nimmt er alles, was nach seinem Stand offen ist. */
export function startRange(tasks: PlanOverview["tasks"], selected: PlanOverview["tasks"]): string | undefined {
  if (selected.length === tasks.filter((t) => !t.committed).length) return undefined;
  return selected.length === 1 ? selected[0].id : `${selected[0].id}-${selected.at(-1)!.id}`;
}

export function PlanDetail({ plan, state, send, online = true, external = false }: { plan: PlanOverview; state: UiState; send: Send; online?: boolean; external?: boolean }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [asked, setAsked] = useState<number | null>(null);
  const [stopping, setStopping] = useState(false);
  const run = state.plan?.file === plan.file ? state.plan : null;
  const running = run?.running ?? false;
  const busy = state.running || (state.plan?.running ?? false);
  // Ging „Anhalten“ mit der Verbindung verloren, muss es noch einmal gehen
  useEffect(() => { if (!running || !online) setStopping(false); }, [running, online]);
  // Neu gelesen heißt neu angesehen, und nach einem Lauf zählt sein Bericht: die alte Ablehnung gilt nicht mehr
  useEffect(() => setAsked(null), [plan.digest, plan.blocker, running]);

  const runTask = (id: string) => run?.tasks.find((t) => t.id === id);
  const open = plan.tasks.filter((t) => !t.committed && runTask(t.id)?.status !== "done");
  const first = Math.max(0, plan.resume ? 0 : open.findIndex((t) => t.id === from));
  const last = Math.max(first, open.some((t) => t.id === to) ? open.findIndex((t) => t.id === to) : open.length - 1);
  const refusal = asked === null || running ? undefined : state.items.slice(asked).findLast((i) => i.kind === "notice" && i.level === "error");
  const blocker = plan.blocker ?? (state.status.mode === "plan" ? "Im Modus „Nur planen“ wird kein Plan ausgeführt. Den Modus änderst du in den Einstellungen." : null);
  const start = () => {
    const range = startRange(plan.tasks, open.slice(first, last + 1));
    setAsked(state.items.length);
    send({ type: "start_plan", file: plan.file, digest: plan.digest, ...(range ? { range } : {}) });
  };

  return (
    <section className="plan">
      <h2>{plan.title}</h2>
      <div className="tasks">{plan.tasks.map((t) => <Task key={t.id} task={t} run={runTask(t.id)} state={state} />)}</div>
      {run && !running && run.report && <p className={`report ${run.outcome ?? ""}`} role="status">{run.report.replace(/^■ /, "")}</p>}
      {refusal?.kind === "notice" && <p className="report failed" role="alert">{refusal.text}</p>}
      {running && <div className="actions"><button disabled={stopping || !online} onClick={() => { setStopping(true); send({ type: "stop" }); }}>{stopping ? "Hält an …" : "Anhalten"}</button></div>}
      {!running && external && <p className="hint">Dieser Plan steht nicht in der Liste, etwa weil er außerhalb des Ordners oder in einem versteckten Unterordner liegt. Im Chat geht es weiter mit <code>/plan {plan.file}</code>.</p>}
      {!running && !external && open.length === 0 && <p className="hint">Alle Aufgaben sind committet.</p>}
      {!running && !external && open.length > 0 && (
        <div className="start">
          {blocker && <p className="report failed">{blocker}</p>}
          <div>
            <p className="hint">Mit dem Start gibst du diese Prüfbefehle für den ganzen Lauf frei:</p>
            {plan.checks.length ? <pre>{plan.checks.join("\n")}</pre> : <p className="hint">Keine. Der Plan nennt keine Prüfbefehle.</p>}
          </div>
          <div className="actions">
            {open.length > 1 && <>
              <label>Von <select value={open[first].id} disabled={plan.resume !== null} onChange={(e) => setFrom(e.target.value)}>{open.map((t) => <option key={t.id}>{t.id}</option>)}</select></label>
              <label>bis <select value={open[last].id} onChange={(e) => setTo(e.target.value)}>{open.slice(first).map((t) => <option key={t.id}>{t.id}</option>)}</select></label>
            </>}
            <button className="primary" disabled={blocker !== null || busy || !online} onClick={start}>{plan.resume ? `Bei ${plan.resume} fortsetzen` : "Starten"}</button>
          </div>
          <p className="hint">Jede bestandene Aufgabe wird lokal committet, nichts wird gepusht.</p>
        </div>
      )}
    </section>
  );
}

/** Ein mit /plan gestarteter Plan von außerhalb steht nicht in der Liste, sein Lauf soll trotzdem zu sehen sein. */
const fromRun = (run: UiPlanRun): PlanOverview => ({
  file: run.file, title: run.file.split(/[\\/]/).at(-1)!, digest: "", checks: [], blocker: null, resume: null, teilbar: false, needsError: null,
  tasks: run.tasks.map((t) => ({ id: t.id, title: t.title, files: [], committed: t.status === "done", braucht: [] }))
});

export function Plans({ state, send, online, onAgent }: { state: UiState; send: Send; online: boolean; onAgent: () => void }) {
  const [plans, setPlans] = useState<PlanSummary[] | null>(null);
  const [chosen, setChosen] = useState("");
  const [plan, setPlan] = useState<PlanOverview | null>(null);
  const [error, setError] = useState("");
  const [round, setRound] = useState(0);
  const run = state.plan;
  const done = run?.tasks.filter((t) => t.status === "done").length ?? 0;
  const listed = (file: string) => plans?.some((p) => p.file === file) ?? false;
  const outside = run && plans && !listed(run.file) ? run : null;
  const file = chosen || (run && (run.running || listed(run.file)) ? run.file : plans?.[0]?.file ?? "");

  useEffect(() => {
    let current = true;
    void fetch("/api/plans").then(async (r) => {
      if (!r.ok) throw new Error(await r.text());
      const list = (await r.json()) as PlanSummary[];
      if (current) { setPlans(list); setError(""); }
    }).catch((e: unknown) => { if (current) setError(`Pläne konnten nicht geladen werden: ${e instanceof Error ? e.message : String(e)}`); });
    return () => { current = false; };
  }, [round, online, run?.running, done]);

  const load = file && listed(file) ? file : "";
  useEffect(() => {
    if (!load) return;
    let current = true;
    void fetch(`/api/plan?file=${encodeURIComponent(load)}`).then(async (r) => {
      if (!r.ok) throw new Error(await r.text());
      const next = (await r.json()) as PlanOverview;
      if (current) { setPlan(next); setError(""); }
    }).catch((e: unknown) => { if (current) setError(e instanceof Error ? e.message : String(e)); });
    return () => { current = false; };
  }, [load, round, online, state.running, done]);

  const list = [...(outside ? [{ file: outside.file, title: fromRun(outside).title, tasks: outside.tasks.length, committed: done }] : []), ...(plans ?? [])];
  return (
    <div className="settings plans">
      <header><h1>Pläne</h1><button className="quiet" onClick={() => setRound((n) => n + 1)}>Aktualisieren</button></header>
      {state.question && <p className="report failed" role="alert">Der Agent wartet auf deine Antwort. <button onClick={onAgent}>Zur Rückfrage</button></p>}
      {error && <p className="error" role="alert">{error}</p>}
      {plans ? <PlanList plans={list} current={file} onSelect={setChosen} /> : !error && <p className="hint">Lädt …</p>}
      {outside && file === outside.file
        ? <PlanDetail key={file} plan={fromRun(outside)} state={state} send={send} online={online} external />
        : plan && plan.file === file && <PlanDetail key={file} plan={plan} state={state} send={send} online={online} />}
    </div>
  );
}
