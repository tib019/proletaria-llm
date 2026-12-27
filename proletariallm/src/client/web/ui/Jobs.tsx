import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ClientMessage, UiJob } from "../state";
import { Entry } from "./Entry";
import { Icon, type IconName } from "./Icon";
import { formatDuration, JOB_STATUS_LABELS } from "./labels";

const MARKS: Record<Exclude<UiJob["status"], "running">, IconName> = { done: "check", failed: "cross", stopped: "stop" };
const LONG_PROMPT = 280;
const NEAR_BOTTOM = 60;

function Mark({ status }: { status: UiJob["status"] }) {
  return status === "running" ? <span className="pulse" /> : <Icon name={MARKS[status]} />;
}

/** Zählt im Sekundentakt mit, solange der Eintrag läuft. */
function Elapsed({ job }: { job: UiJob }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (job.endedAt !== null) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [job.endedAt]);
  return <span className="value">{formatDuration(Math.max(0, Math.round(((job.endedAt ?? now) - job.startedAt) / 1000)))}</span>;
}

export function JobList({ jobs, onOpen }: { jobs: UiJob[]; onOpen: (id: string) => void }) {
  return (
    <section>
      <h2>Hintergrundaufgaben</h2>
      <ul className="jobs">
        {jobs.toReversed().map((job) => (
          <li key={job.id}>
            <button className={`nav job ${job.status}`} title={job.title} onClick={() => onOpen(job.id)}>
              <Mark status={job.status} />
              <span className={job.kind === "shell" ? "name path" : "name"}>{job.title}</span>
              <span className="visually-hidden">{JOB_STATUS_LABELS[job.status]}</span>
              <Elapsed job={job} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Prompt({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > LONG_PROMPT || text.split("\n").length > 5;
  return (
    <div className="job-prompt">
      <p className={long && !open ? "clamped" : undefined}>{text}</p>
      {long && <button className="quiet" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Weniger anzeigen" : "Mehr anzeigen"}</button>}
    </div>
  );
}

export function JobDetail({ job, cwd, send, onBack }: { job: UiJob; cwd: string; send: (message: ClientMessage) => void; onBack: () => void }) {
  const scroller = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  useLayoutEffect(() => { const el = scroller.current; if (el && following.current) el.scrollTop = el.scrollHeight; }, [job.items, job.output]);
  const running = job.status === "running";
  const last = job.items.at(-1);
  const waiting = running && job.kind === "agent" && !(last?.kind === "tool" && last.status === "running");
  return (
    <div className="job-detail">
      <header>
        <button className="round" aria-label="Zurück zur Übersicht" onClick={onBack}><Icon name="chevron" className="back" /></button>
        <h2 title={job.title}>{job.title}</h2>
        {running && job.stoppable && <button className="round" aria-label="Anhalten" title="Anhalten" onClick={() => send({ type: "stop_job", id: job.id })}><Icon name="stop" /></button>}
      </header>
      <p className={`job-meta ${job.status}`}>
        <Mark status={job.status} /><span>{JOB_STATUS_LABELS[job.status]}</span>
        {job.kind === "agent" && <span>{job.agent} · {job.model}</span>}
        <Elapsed job={job} />
      </p>
      <div className="job-scroll" ref={scroller} tabIndex={0} aria-label="Verlauf" role="region" onScroll={(e) => { const el = e.currentTarget; following.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM; }}>
        <Prompt text={job.prompt} />
        {job.kind === "shell"
          ? <pre className="job-output">{job.output || (running ? "Noch keine Ausgabe." : "Keine Ausgabe.")}</pre>
          : job.items.map((item) => <Entry key={item.id} item={item} cwd={cwd} />)}
        {waiting && <p className="busy"><span className="pulse" />{last?.kind === "assistant" ? "Schreibt" : last?.kind === "thinking" ? "Denkt nach" : "Überlegt den nächsten Schritt"}</p>}
      </div>
    </div>
  );
}
