import type { Job, JobStatus, PlanStand } from "@/core/firma/queue";
import { ORDER_STATUS_LABELS } from "./labels";

/** Läuft an diesem Teil gerade jemand? */
const ACTIVE: ReadonlyArray<JobStatus> = ["arbeitet", "prueft", "braucht_dich"];

/** Aufgabenkennungen, auf die dieses Teil noch wartet; ohne eigenes Teil steht eine Aufgabe schon im Projekt. */
export function waitingFor(part: Job, parts: Job[]): string[] {
  return (part.teil?.braucht ?? []).filter((id) => parts.some((other) => other.teil?.aufgabe === id && other.status !== "fertig"));
}

function mark(status: JobStatus): { sign: string; name: string; kind: string } {
  if (status === "fertig") return { sign: "✔", name: "fertig", kind: "done" };
  if (ACTIVE.includes(status)) return { sign: "●", name: "arbeitet", kind: "active" };
  if (status === "gescheitert") return { sign: "✖", name: "gescheitert", kind: "failed" };
  if (status === "angehalten") return { sign: "■", name: "angehalten", kind: "held" };
  return { sign: "○", name: "wartet", kind: "open" };
}

/** Wer daran sitzt und was gerade geschieht, immer auch als Text. */
function info(part: Job, parts: Job[], who: string): string {
  if (part.status === "fertig") return who;
  const open = part.status === "wartet" ? waitingFor(part, parts) : [];
  if (open.length) return `wartet auf ${open.join(", ")}`;
  return [who, ORDER_STATUS_LABELS[part.status]].filter(Boolean).join(" · ");
}

/** Die Aufgaben eines geteilten Plans. runs: Teile mit Verlauf, nur sie lassen sich öffnen. */
export function SharedTasks({ parts, stand, names, runs, onOpen }: { parts: Job[]; /** Stand des Sammelauftrags: er zählt auch, was schon vorher committet war */ stand?: PlanStand; names: Record<string, string>; runs: ReadonlySet<string>; onOpen: (id: string) => void }) {
  const { erledigt, gesamt } = stand ?? { erledigt: parts.filter((part) => part.status === "fertig").length, gesamt: parts.length };
  const working = parts.filter((part) => ACTIVE.includes(part.status)).length;
  return (
    <section aria-label="Aufgaben">
      <h2>Aufgaben</h2>
      <p className="hint">{`${erledigt} von ${gesamt} fertig${working ? ` · ${working} ${working === 1 ? "arbeitet" : "arbeiten"}` : ""}`}</p>
      <ul className="shared-tasks">
        {parts.map((part) => {
          const { sign, name, kind } = mark(part.status);
          const row = (
            <>
              <span className="mark" role="img" aria-label={name}>{sign}</span>
              <span className="id">{part.teil?.aufgabe}</span>
              <span className="name">{part.teil?.titel}</span>
              <span className="info">{info(part, parts, part.agent ? names[part.agent] ?? "nicht mehr hier" : "")}</span>
            </>
          );
          return (
            <li key={part.id} className={`task ${kind}`}>
              {runs.has(part.id) ? <button data-part={part.id} onClick={() => onOpen(part.id)}>{row}</button> : <div>{row}</div>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
