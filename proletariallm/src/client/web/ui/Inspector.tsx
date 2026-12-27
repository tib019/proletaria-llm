import { allSteps, type ClientMessage, type FileEdit, type UiState } from "../state";
import { DiffBody, DiffStat } from "./Diff";
import { Icon } from "./Icon";
import { JobDetail, JobList } from "./Jobs";
import { shortPath } from "./labels";

const TODO_LABELS = { pending: "offen", in_progress: "in Arbeit", completed: "erledigt" };

function changesByFile(state: UiState): Array<[string, FileEdit[]]> {
  const files = new Map<string, FileEdit[]>();
  for (const item of allSteps(state)) {
    if (item.status !== "completed") continue;
    for (const edit of item.edits) {
      const path = shortPath(edit.path, state.status.cwd);
      files.set(path, [...(files.get(path) ?? []), edit]);
    }
  }
  return [...files];
}

export function Inspector({ state, job: open, onJob = () => undefined, send = () => undefined }: {
  state: UiState; job?: string; onJob?: (id: string | undefined) => void; send?: (message: ClientMessage) => void;
}) {
  const job = state.jobs.find((j) => j.id === open);
  if (job) return <aside className="inspector" aria-label="Hintergrundaufgabe"><JobDetail key={job.id} job={job} cwd={state.status.cwd} send={send} onBack={() => onJob(undefined)} /></aside>;
  const changes = changesByFile(state);
  const { contextPercent } = state.status;
  return (
    <aside className="inspector" aria-label="Änderungen und Aufgaben">
      {state.jobs.length > 0 && <JobList jobs={state.jobs} onOpen={onJob} />}
      {state.todos.length > 0 && (
        <section>
          <h2>Aufgaben</h2>
          <ul className="todos">
            {state.todos.map((todo, i) => (
              <li key={i} className={todo.status}>
                {todo.status === "completed" ? <Icon name="check" /> : <span className={todo.status === "in_progress" ? "pulse" : "ring"} />}
                <span>{todo.content}</span><span className="visually-hidden">{TODO_LABELS[todo.status]}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {changes.length > 0 && (
        <section>
          <h2>Änderungen</h2>
          {changes.map(([path, edits]) => (
            <details key={path} className="change">
              <summary><Icon name="chevron" className="chevron" /><span className="path"><bdi>{path}</bdi></span><DiffStat edits={edits} /></summary>
              {edits.map((edit, i) => <DiffBody key={i} edit={edit} />)}
            </details>
          ))}
        </section>
      )}
      {contextPercent !== null && (
        <section>
          <h2>Kontext<span className="value">{contextPercent} %</span></h2>
          <div className="meter" role="meter" aria-label="Füllung des Kontextfensters" aria-valuenow={contextPercent} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${contextPercent}%` }} /></div>
          <p className="hint">Wird es voll, fasst der Agent Älteres selbst zusammen.</p>
        </section>
      )}
      {state.jobs.length === 0 && state.todos.length === 0 && changes.length === 0 && contextPercent === null && <p className="hint">Hier erscheinen Aufgaben, Subagenten und geänderte Dateien.</p>}
    </aside>
  );
}
