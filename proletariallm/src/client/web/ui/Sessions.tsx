import { useEffect, useRef, useState } from "react";
import type { ClientMessage, ProjectSummary, SessionSummary } from "../state";
import { Icon } from "./Icon";
import { formatDate } from "./labels";
import { Menu } from "./Menu";

type Send = (message: ClientMessage) => void;
const NO_BRANCH = "Ohne Branch";
const MAX_TITLE = 80;

export const folderName = (folder: string) => folder.split(/[\\/]/).filter(Boolean).at(-1) ?? folder;

/** Der ausgecheckte Branch zuerst, dann nach dem neuesten Chat; Chats ohne Branch am Ende. */
export function branchGroups({ branch, sessions }: ProjectSummary): Array<[string, SessionSummary[]]> {
  const groups = new Map<string, SessionSummary[]>();
  for (const s of sessions) groups.set(s.branch ?? "", [...(groups.get(s.branch ?? "") ?? []), s]);
  const rank = (name: string) => (name === "" ? 2 : name === branch ? 0 : 1);
  return [...groups].sort(([a], [b]) => rank(a) - rank(b)).map(([name, list]) => [name || NO_BRANCH, list]);
}

function Session({ session, current, locked, folder, send, onOpen }: { session: SessionSummary; current: boolean; locked: boolean; folder: string; send: Send; onOpen: () => void }) {
  const [mode, setMode] = useState<"menu" | "rename" | "delete" | null>(null);
  const [name, setName] = useState(session.title);
  const more = useRef<HTMLButtonElement>(null);
  const back = useRef(false);
  // Nach Taste oder „Abbrechen“ verschwindet das fokussierte Element; ohne Rückgabe begänne die Tastatur wieder ganz oben
  useEffect(() => { if (mode === null && back.current) { back.current = false; more.current?.focus(); } }, [mode]);
  const close = () => { back.current = true; setMode(null); };
  const rename = () => {
    setMode(null);
    const title = name.trim();
    if (title && title !== session.title) send({ type: "rename_session", id: session.id, title, folder });
  };
  if (mode === "rename") return (
    <input className="rename" autoFocus value={name} maxLength={MAX_TITLE} aria-label="Neuer Name" onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} onBlur={rename}
      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); back.current = true; rename(); } else if (e.key === "Escape") { e.stopPropagation(); close(); } }} />
  );
  if (mode === "delete") return (
    <div className="confirm-delete" role="alert" onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } }}>
      <p>„{session.title}“ endgültig löschen?</p>
      <div className="actions">
        <button className="primary" autoFocus onClick={() => { setMode(null); send({ type: "delete_session", id: session.id, folder }); }}>Löschen</button>
        <button className="quiet" onClick={close}>Abbrechen</button>
      </div>
    </div>
  );
  return (
    <div className="session-row" data-open={mode === "menu" || undefined}>
      <button className="nav session" aria-current={current ? "true" : undefined} disabled={locked && !current} title={`${session.title}\n${formatDate(session.updatedAt)}`}
        onClick={() => { if (!current) send({ type: "open_session", id: session.id, folder }); onOpen(); }}>{session.title}</button>
      <button ref={more} className="round more" aria-label={`Mehr zu ${session.title}`} aria-haspopup="menu" aria-expanded={mode === "menu"} onClick={() => setMode(mode === "menu" ? null : "menu")}><Icon name="more" /></button>
      {mode === "menu" && (
        <Menu label={session.title} onClose={() => setMode(null)}>
          <button role="menuitem" onClick={() => { setName(session.title); setMode("rename"); }}><Icon name="edit" />Umbenennen</button>
          <button role="menuitem" className="error" disabled={locked && current} title={locked && current ? "Hier arbeitet der Agent noch" : undefined} onClick={() => setMode("delete")}><Icon name="trash" />Löschen</button>
        </Menu>
      )}
    </div>
  );
}

/** Chats nach Projekt und darin nach Branch. Das offene Projekt ist aufgeklappt, die anderen klappt man bei Bedarf auf. */
export function Sessions({ projects, open, current, running, send, onOpen }: { projects: ProjectSummary[]; /** offener Projektordner */ open: string; current: string; running: boolean; send: Send; onOpen: () => void }) {
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const isOpen = (key: string, fallback: boolean) => toggled[key] ?? fallback;
  const toggle = (key: string, now: boolean) => setToggled((old) => ({ ...old, [key]: !now }));
  return (
    <div className="sessions">
      {projects.map((project) => {
        const { folder, branch, sessions } = project;
        const here = folder === open;
        const shown = isOpen(folder, here);
        const groups = branchGroups(project);
        // Ohne Git gibt es keine Branches, dann braucht es auch keine Zwischenüberschrift
        const plain = groups.length <= 1 && (groups[0]?.[0] ?? NO_BRANCH) === NO_BRANCH && !branch;
        const list = (chats: SessionSummary[]) => chats.map((s) => <Session key={s.id} session={s} current={here && s.id === current} locked={running} folder={folder} send={send} onOpen={onOpen} />);
        return (
          <section key={folder} aria-label={folderName(folder)}>
            <button className="nav project" aria-expanded={shown} title={folder} onClick={() => toggle(folder, shown)}>
              <Icon name="chevron" className="chevron" /><span>{folderName(folder)}</span><span className="value">{sessions.length || ""}</span>
            </button>
            {shown && (
              <div className="branches">
                {!here && <button className="nav open-project" disabled={running} onClick={() => { send({ type: "open_project", folder }); onOpen(); }}>Projekt öffnen</button>}
                {sessions.length === 0 && here && <p className="hint">Noch keine Chats.</p>}
                {plain ? list(sessions) : groups.map(([name, chats]) => {
                  const key = `${folder}\n${name}`;
                  const visible = isOpen(key, true);
                  return (
                    <div key={name} className="branch">
                      <button className="nav branch-name" aria-expanded={visible} title={name === branch ? `${name} (gerade ausgecheckt)` : name} onClick={() => toggle(key, visible)}>
                        <Icon name="branch" /><span>{name}</span>{name === branch && <span className="value">aktiv</span>}
                      </button>
                      {visible && list(chats)}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
