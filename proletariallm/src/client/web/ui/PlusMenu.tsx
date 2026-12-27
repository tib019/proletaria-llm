import { useEffect, useRef, useState, type ReactNode } from "react";
import type { PermissionMode } from "@/shared/types";
import type { IssueList, UiInfo } from "../state";
import { Icon, type IconName } from "./Icon";
import { modeLabel, MODES } from "./labels";
import { Menu } from "./Menu";

export type PlusPage = "start" | "issues" | "plugins" | "mode";
export const issuePrompt = (repo: string, { number, title }: IssueList["issues"][number]) => `Sieh dir das GitHub-Issue #${number} in ${repo} an („${title}“) und setze es um.`;

function Item({ icon, value, next, disabled, onClick, children }: { icon?: IconName; value?: ReactNode; next?: boolean; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" role="menuitem" disabled={disabled} aria-haspopup={next ? "menu" : undefined} onClick={onClick}>
      {icon && <Icon name={icon} />}<span>{children}</span>{value !== undefined && <span className="value">{value}</span>}{next && <Icon name="chevron" className="chevron" />}
    </button>
  );
}

/** Erst beim Öffnen geladen: gh fragt das Netz */
function Issues({ onIssue }: { onIssue: (text: string) => void }) {
  const [list, setList] = useState<IssueList>();
  const [problem, setProblem] = useState("");
  useEffect(() => {
    let stale = false;
    void (async () => {
      try {
        const response = await fetch("/api/issues");
        if (!response.ok) throw new Error(await response.text());
        const loaded = (await response.json()) as IssueList;
        if (!stale) setList(loaded);
      } catch (error) { if (!stale) setProblem((error as Error).message); }
    })();
    return () => { stale = true; };
  }, []);
  if (problem) return <p className="hint error" role="alert">{problem}</p>;
  if (!list) return <p className="hint" role="status">Lädt …</p>;
  if (!list.issues.length) return <p className="hint">Keine offenen Issues</p>;
  return <>{list.issues.map((issue) => <Item key={issue.number} value={`#${issue.number}`} onClick={() => onIssue(issuePrompt(list.repo, issue))}>{issue.title}</Item>)}</>;
}

export function PlusMenu({ info, mode, start = "start", onClose, onFiles, onFolder, onIssue, onSearch, onSettings, onMode }: {
  info?: UiInfo | null; mode: PermissionMode; start?: PlusPage; onClose: () => void; onFiles: () => void; onFolder: () => void;
  onIssue: (text: string) => void; onSearch: (initial: string) => void; onSettings: () => void; onMode: (mode: PermissionMode) => void;
}) {
  const [page, setPage] = useState<PlusPage>(start);
  const [confirming, setConfirming] = useState<PermissionMode>();
  const body = useRef<HTMLDivElement>(null);
  const opened = useRef(page);
  // Beim Seitenwechsel verschwindet der Eintrag mit dem Fokus; ohne das wäre das Menü per Tastatur verloren
  useEffect(() => {
    if (opened.current === page) return;
    opened.current = page;
    body.current?.querySelector<HTMLElement>("[role^=menuitem]:not(:disabled)")?.focus();
  }, [page]);
  const pick = (action: () => void) => () => { onClose(); action(); };
  const offline = info?.mcp.filter((server) => server.error).length;

  return (
    <Menu label="Hinzufügen" className="plus-menu" onClose={onClose}>
      <div ref={body}>
        {page !== "start" && <button type="button" role="menuitem" onClick={() => { setPage("start"); setConfirming(undefined); }}><Icon name="chevron" className="back" /><span>Zurück</span></button>}
        {page === "start" && (
          <>
            <Item icon="clip" value="Strg+U" onClick={pick(onFiles)}>Dateien oder Fotos hinzufügen</Item>
            {info?.folders && <Item icon="folder" onClick={pick(onFolder)}>Ordner hinzufügen</Item>}
            <Item icon="issue" next disabled={!info?.github} onClick={() => setPage("issues")}>GitHub-Issue importieren{!info?.github && <small>Kein GitHub-Repo in diesem Ordner.</small>}</Item>
            <Item icon="slash" onClick={pick(() => onSearch("/"))}>Slash-Befehle</Item>
            <Item icon="plug" next value={offline ? `${offline} nicht verbunden` : info?.plugins.length} onClick={() => setPage("plugins")}>Plugins</Item>
            <Item icon="shield" next value={modeLabel(mode)} onClick={() => setPage("mode")}>Berechtigungsmodus</Item>
          </>
        )}
        {page === "issues" && <Issues onIssue={(text) => pick(() => onIssue(text))()} />}
        {page === "plugins" && (
          <>
            <Item icon="settings" onClick={pick(onSettings)}>Hochladen und verwalten</Item>
            {info?.plugins.map((plugin) => <Item key={plugin.name} icon="plug" onClick={pick(() => onSearch(`/${plugin.name}:`))}>{plugin.name}{plugin.detail && <small>{plugin.detail}</small>}</Item>)}
          </>
        )}
        {page === "mode" && MODES.map(({ mode: option, label, hint, risky }) => (
          <div key={option}>
            <button type="button" role="menuitemradio" aria-checked={mode === option} onClick={() => (risky && mode !== option ? setConfirming(option) : pick(() => onMode(option))())}>
              <Icon name="check" className={mode === option ? "" : "unchecked"} /><span>{label}<small>{hint}</small></span>
            </button>
            {confirming === option && (
              <div className="confirm" role="alert">
                <p>Der Agent führt dann auch Befehle aus, ohne dich zu fragen.</p>
                <div className="actions">
                  <button type="button" role="menuitem" className="primary" onClick={pick(() => onMode(option))}>Trotzdem einschalten</button>
                  <button type="button" role="menuitem" className="quiet" onClick={() => setConfirming(undefined)}>Abbrechen</button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </Menu>
  );
}
