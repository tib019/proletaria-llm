import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { runningStep, type ClientMessage, type UiState, type UiUpload } from "../state";
import { Composer, type Draft } from "./Composer";
import { Entry } from "./Entry";
import { Icon } from "./Icon";
import { runningJobsLabel } from "./labels";
import { QuestionCard } from "./QuestionCard";

const NEAR_BOTTOM = 80;

function activity(state: UiState): string | undefined {
  if (!state.running || state.question) return undefined;
  const last = state.items.at(-1);
  if (last?.kind === "thinking") return "Denkt nach";
  if (last?.kind === "tool" && last.status === "running") return "Arbeitet";
  return last?.kind === "assistant" ? "Schreibt" : "Überlegt den nächsten Schritt";
}

export function Chat({ state, send, online, draft, vision, onSettings, onSearch, onJob, onSend, locked, placeholder, intro, above }: {
  state: UiState; send: (message: ClientMessage) => void; online?: boolean; draft?: Draft; vision?: boolean; onSettings?: () => void; onSearch?: () => void; onJob?: (id: string) => void;
  onSend?: (text: string, images: UiUpload[]) => void; locked?: string; placeholder?: string;
  /** statt der Begrüßung */
  intro?: ReactNode;
  /** über dem Eingabefeld */
  above?: ReactNode;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const [following, setFollowing] = useState(true);
  const toEnd = () => { const el = scroller.current; if (el) el.scrollTop = el.scrollHeight; };

  useLayoutEffect(() => { if (following) toEnd(); }, [state.items, state.question, following]);

  // Wächst das Eingabefeld oder ändert sich das Fenster, bleibt das Ende trotzdem im Blick
  useEffect(() => {
    const el = scroller.current;
    if (!following || !el) return;
    const observer = new ResizeObserver(toEnd);
    observer.observe(el);
    observer.observe(el.firstElementChild!);
    return () => observer.disconnect();
  }, [following]);

  const busy = activity(state);
  const active = state.jobs.filter((job) => job.status === "running");
  const asking = state.question?.kind === "permission" ? runningStep(state) : undefined;
  const empty = state.items.length === 0 && !state.running;
  return (
    <div className="chat">
      <div className="scroller" ref={scroller} onScroll={(e) => { const el = e.currentTarget; setFollowing(el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM); }}>
        <div className="column">
          {empty && intro && <div className="welcome">{intro}</div>}
          {empty && !intro && (
            <div className="welcome">
              <h1>Was soll ich bauen?</h1>
              <p>{state.status.cwd && <span className="path">{state.status.cwd}</span>}</p>
              <p><kbd>Strg</kbd> <kbd>K</kbd> findet Befehle, Skills und Sitzungen.</p>
            </div>
          )}
          {state.items.map((item) => <Entry key={item.id} item={item} cwd={state.status.cwd} />)}
          <p className="busy" role="status">{busy && <><span className="pulse" />{busy}</>}</p>
        </div>
      </div>
      <div className="dock column">
        {!following && <button className="round jump" aria-label="Zum Ende" title="Zum Ende" onClick={() => setFollowing(true)}><Icon name="down" /></button>}
        {state.question && <QuestionCard key={state.question.id} question={state.question} edits={asking?.edits ?? []} cwd={state.status.cwd} send={send} />}
        {active.length > 0 && <button className="working" onClick={() => onJob?.(active.at(-1)!.id)}><span className="pulse" />{runningJobsLabel(active)}</button>}
        {above}
        <Composer running={state.running} send={send} online={online} draft={draft} vision={vision} status={state.status.model && !onSend ? state.status : undefined} onSettings={onSettings} onSearch={onSearch} onSend={onSend} locked={locked} placeholder={placeholder} />
      </div>
    </div>
  );
}
