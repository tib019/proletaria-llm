import type { ClientMessage, SessionSummary } from "../state";
import { Icon } from "./Icon";

export type View = "agent" | "plans" | "design" | "analysis" | "settings";

const dayOf = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

/** Heute, Gestern, Früher; leere Gruppen fehlen */
function groups(sessions: SessionSummary[], now = new Date()): Array<[string, SessionSummary[]]> {
  const age = (s: SessionSummary) => Math.round((dayOf(now) - dayOf(new Date(s.updatedAt))) / 86_400_000);
  const all: Array<[string, SessionSummary[]]> = [
    ["Heute", sessions.filter((s) => age(s) <= 0)], ["Gestern", sessions.filter((s) => age(s) === 1)], ["Früher", sessions.filter((s) => age(s) > 1)]
  ];
  return all.filter(([, list]) => list.length > 0);
}

export function Sidebar({ view, current, sessions, running, plan, folder, onView, send, onSearch }: {
  view: View; current: string; sessions: SessionSummary[]; running: boolean;
  /** Fortschritt des laufenden Plans */
  plan?: { done: number; total: number };
  /** nur im Programm: der offene Projektordner */
  folder?: string;
  onView: (view: View) => void; send: (message: ClientMessage) => void; onSearch?: () => void;
}) {
  const locked = running ? "Erst möglich, wenn die laufende Arbeit fertig ist" : undefined;
  return (
    <nav className="sidebar" aria-label="Navigation">
      <p className="brand">ProletariaLLM</p>
      {folder !== undefined && (
        <button className="nav folder" disabled={running} title={`${folder} – ${locked ?? "anderen Ordner öffnen"}`} onClick={() => send({ type: "choose_folder" })}>
          <Icon name="folder" /><span>{folder.split(/[\\/]/).filter(Boolean).at(-1) ?? folder}</span>
        </button>
      )}
      <div className="group">
        <button className="nav" disabled={running} title={locked} onClick={() => { send({ type: "new_session" }); onView("agent"); }}><Icon name="plus" />Neue Sitzung</button>
        <button className="nav" onClick={onSearch}><Icon name="search" />Suchen<kbd>Strg K</kbd></button>
      </div>
      <div className="group">
        <button className="nav" aria-current={view === "agent" ? "page" : undefined} onClick={() => onView("agent")}><Icon name="chat" />Agent</button>
        <button className="nav" aria-current={view === "plans" ? "page" : undefined} onClick={() => onView("plans")}><Icon name="plan" />Pläne{plan && <span className="value">{`${plan.done}/${plan.total}`}</span>}</button>
        <button className="nav" aria-current={view === "design" ? "page" : undefined} onClick={() => onView("design")}><Icon name="design" />Design</button>
        <button className="nav" aria-current={view === "analysis" ? "page" : undefined} onClick={() => onView("analysis")}><Icon name="analysis" />Analyse</button>
        <button className="nav" aria-current={view === "settings" ? "page" : undefined} onClick={() => onView("settings")}><Icon name="settings" />Einstellungen</button>
      </div>
      <div className="sessions">
        {groups(sessions).map(([label, list]) => (
          <section key={label}>
            <h2>{label}</h2>
            {list.map((s) => (
              <button key={s.id} className="nav session" aria-current={s.id === current ? "true" : undefined} disabled={running && s.id !== current}
                onClick={() => { if (s.id !== current) send({ type: "open_session", id: s.id }); onView("agent"); }}>{s.title}</button>
            ))}
          </section>
        ))}
      </div>
    </nav>
  );
}
