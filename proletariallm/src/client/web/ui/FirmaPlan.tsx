import type { Job } from "@/core/firma/queue";
import type { PlanOverview } from "@/core/plan/overview";

/** „3 von 9 · T04“; leer, wenn der Auftrag kein Plan ist */
export function progressLabel({ plan, stand }: Pick<Job, "plan" | "stand">): string {
  if (!plan || !stand) return "";
  return `${stand.erledigt} von ${stand.gesamt}${stand.aufgabe ? ` · ${stand.aufgabe}` : ""}`;
}

/** Was ein Plan tut: seine Aufgaben und die Befehle, die dabei laufen. */
export function PlanFacts({ plan }: { plan: PlanOverview }) {
  return (
    <>
      <ul className="plan-tasks">
        {plan.tasks.map((task) => <li key={task.id}>{task.id} {task.title}{task.committed && <span className="hint"> · erledigt</span>}</li>)}
      </ul>
      {plan.checks.length > 0
        ? <><p className="hint">Diese Befehle laufen ohne weitere Rückfrage auf deinem Rechner.</p><pre className="report">{plan.checks.join("\n")}</pre></>
        : <p className="hint">Der Plan nennt keine Prüfbefehle.</p>}
    </>
  );
}

/** Ein ausgewählter Plan, bereit zum Übergeben. */
export function PlanOffer({ plan, disabled, onGive }: { plan: PlanOverview; disabled: boolean; onGive: () => void }) {
  const finished = plan.tasks.every((task) => task.committed);
  return (
    <section className="proposal" aria-label={`Plan ${plan.title}`}>
      <h3>{plan.title}</h3>
      <PlanFacts plan={plan} />
      {plan.blocker && <p className="hint">{plan.blocker.startsWith("Im Repo liegen") ? "Im Projekt liegt etwas, das noch nicht committet ist. Der Raum arbeitet mit dem letzten Commit." : plan.blocker}</p>}
      {finished && <p className="hint">In diesem Plan ist nichts mehr offen.</p>}
      <div className="actions"><button className="primary" disabled={disabled || finished} onClick={onGive}>Plan geben</button></div>
    </section>
  );
}
