import type { ClientMessage, ProjectSummary } from "../state";
import { Icon } from "./Icon";
import { folderName, Sessions } from "./Sessions";

export type View = "agent" | "plans" | "design" | "analysis" | "firma" | "settings";

export function Sidebar({ view, current, projects, open, running, plan, folder, firma, onView, send, onSearch }: {
  view: View; current: string; projects: ProjectSummary[]; /** offener Projektordner */ open: string; running: boolean;
  /** Fortschritt des laufenden Plans */
  plan?: { done: number; total: number };
  /** nur im Programm: der offene Projektordner */
  folder?: string;
  /** fehlt, wo es keine Firma gibt; calls: Aufträge, die auf den Nutzer warten */
  firma?: { calls: number };
  onView: (view: View) => void; send: (message: ClientMessage) => void; onSearch?: () => void;
}) {
  const locked = running ? "Erst möglich, wenn die laufende Arbeit fertig ist" : undefined;
  return (
    <nav className="sidebar" aria-label="Navigation">
      <p className="brand">ProletariaLLM</p>
      {folder !== undefined && (
        <button className="nav folder" disabled={running} title={`${folder} – ${locked ?? "anderen Ordner öffnen"}`} onClick={() => send({ type: "choose_folder" })}>
          <Icon name="folder" /><span>{folderName(folder)}</span>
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
        {firma && <button className="nav" aria-current={view === "firma" ? "page" : undefined} onClick={() => onView("firma")}><Icon name="firma" />Firma{firma.calls > 0 && <span className="value">{firma.calls}</span>}</button>}
        <button className="nav" aria-current={view === "settings" ? "page" : undefined} onClick={() => onView("settings")}><Icon name="settings" />Einstellungen</button>
      </div>
      <Sessions projects={projects} open={open} current={current} running={running} send={send} onOpen={() => onView("agent")} />
    </nav>
  );
}
