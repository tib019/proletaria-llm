import type { UiItem } from "../state";
import { Diff, DiffStat } from "./Diff";
import { Icon, type IconName } from "./Icon";
import { shortDetail, shortPath, STATUS_LABELS, toolLabel } from "./labels";

type ToolItem = Extract<UiItem, { kind: "tool" }>;
const MARKS: Record<string, IconName> = { completed: "check", failed: "cross", blocked: "block" };

export function ToolStep({ item, cwd = "" }: { item: ToolItem; cwd?: string }) {
  const failed = item.status === "failed" || item.status === "blocked";
  return (
    <details className={`step ${item.status}`}>
      <summary>
        {item.status === "running" ? <span className="pulse" /> : <Icon name={MARKS[item.status]} />}
        <span className="tool">{toolLabel(item.name)}</span>
        <span className="summary">{shortDetail(item.name, item.summary, cwd)}</span>
        {item.edits.length > 0 && !failed && <DiffStat edits={item.edits} />}
        <span className={failed ? "state" : "visually-hidden"}>{STATUS_LABELS[item.status]}</span>
        <Icon name="chevron" className="chevron" />
      </summary>
      <div className="detail">
        {item.edits.map((edit, i) => <Diff key={i} edit={{ ...edit, path: shortPath(edit.path, cwd) }} />)}
        {(item.edits.length === 0 || failed) && <pre>{item.output || (item.status === "running" ? "Noch keine Ausgabe." : "Keine Ausgabe.")}</pre>}
      </div>
    </details>
  );
}
