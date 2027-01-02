import { useEffect, useState } from "react";
import type { Job } from "@/core/firma/queue";
import type { PlanOverview, PlanSummary } from "@/core/plan/overview";
import type { FirmaMessage } from "../firma-state";
import { PlanList } from "./Plans";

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
        {plan.tasks.map((task) => <li key={task.id}>{task.id} {task.title}{plan.teilbar && !task.committed && <span className="hint"> · {task.braucht.length ? `braucht ${task.braucht.join(", ")}` : "sofort"}</span>}{task.committed && <span className="hint"> · erledigt</span>}</li>)}
      </ul>
      {plan.checks.length > 0
        ? <><p className="hint">Diese Befehle laufen ohne weitere Rückfrage auf deinem Rechner.</p><pre className="report">{plan.checks.join("\n")}</pre></>
        : <p className="hint">Der Plan nennt keine Prüfbefehle.</p>}
    </>
  );
}

/** Ein ausgewählter Plan, bereit zum Übergeben. */
export function PlanOffer({ plan, shared, disabled, onGive }: { plan: PlanOverview; shared: boolean; disabled: boolean; onGive: () => void }) {
  const finished = plan.tasks.every((task) => task.committed);
  return (
    <section className="proposal" aria-label={`Plan ${plan.title}`}>
      <h3>{plan.title}</h3>
      <PlanFacts plan={plan} />
      {shared && plan.teilbar && <p className="hint">Der Raum teilt sich diesen Plan.</p>}
      {plan.needsError && <p className="error" role="alert">{plan.needsError}</p>}
      {plan.blocker && <p className="hint">{plan.blocker.startsWith("Im Repo liegen") ? "Im Projekt liegt etwas, das noch nicht committet ist. Der Raum arbeitet mit dem letzten Commit." : plan.blocker}</p>}
      {finished && <p className="hint">In diesem Plan ist nichts mehr offen.</p>}
      <div className="actions"><button className="primary" disabled={disabled || finished || plan.needsError !== null} onClick={onGive}>Plan geben</button></div>
    </section>
  );
}

interface Loaded<T> { url: string; data?: T; error?: string }

/** Lädt, sobald sich die Adresse ändert; leer heißt nichts laden. Eine späte Antwort zur alten Adresse zählt nicht. */
function useLoaded<T>(url: string): Loaded<T> {
  const [state, setState] = useState<Loaded<T>>({ url: "" });
  useEffect(() => {
    setState({ url });
    if (!url) return;
    let current = true;
    void fetch(url).then(async (r) => {
      if (!r.ok) throw new Error(await r.text());
      const data = (await r.json()) as T;
      if (current) setState({ url, data });
    }).catch((e: Error) => { if (current) setState({ url, error: e.message }); });
    return () => { current = false; };
  }, [url]);
  return state.url === url ? state : { url };
}
const planUrl = (projekt: string, datei: string) => `/api/firma/plan?${new URLSearchParams({ projekt, datei })}`;

/** Die Pläne des Projekts, geladen erst beim Aufklappen. */
export function RoomPlans({ projekt, an, raum, disabled, send }: { projekt: string; an: string; raum: boolean; disabled: boolean; send: (message: FirmaMessage) => void }) {
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState("");
  const list = useLoaded<PlanSummary[]>(open ? `/api/firma/plans?${new URLSearchParams({ projekt })}` : "");
  const plan = useLoaded<PlanOverview>(open && file ? planUrl(projekt, file) : "");
  const error = list.error ?? plan.error;
  const give = (chosen: PlanOverview) => { send({ type: "firma_plan", an, datei: chosen.file, digest: chosen.digest }); setFile(""); };
  return (
    <details className="list" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary><span>Fertigen Plan geben</span></summary>
      <div className="person">
        {error ? <p className="error" role="alert">{error}</p> : open && (!list.data || (file && !plan.data)) && <p className="hint" role="status">Lädt …</p>}
        {list.data && <PlanList plans={list.data} current={file} onSelect={setFile} />}
        {plan.data && <PlanOffer plan={plan.data} shared={raum} disabled={disabled} onGive={() => give(plan.data!)} />}
      </div>
    </details>
  );
}

/** Der Plan im Projekt, falls er neuer ist als der, an dem der Auftrag gerade hängt. */
export function useNewerPlan(job: Job, projekt?: string): PlanOverview | undefined {
  const waiting = job.status === "gescheitert" || job.status === "angehalten";
  const { data } = useLoaded<PlanOverview>(projekt && job.plan && !job.plan.fertig && waiting ? planUrl(projekt, job.plan.datei) : "");
  return data && data.digest !== job.plan?.digest ? data : undefined;
}

/** Fragt beim Zurückgeben, ob die neue Fassung gelten soll. */
export function NewerPlan({ plan, checked, onChange }: { plan: PlanOverview; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <section className="proposal" aria-label="Neue Fassung des Plans">
      <label className="check"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />Der Plan im Projekt ist neuer. Neue Fassung verwenden</label>
      {checked && <PlanFacts plan={plan} />}
    </section>
  );
}
