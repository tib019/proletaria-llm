# Firma, Teil 3: Pläne in der Oberfläche

Räume können Pläne schon ausführen. Jetzt lassen sie sich im Programm vergeben und verfolgen. Setzt den Plan-Teil von T04 und T05 aus `2026-12-28-firma-plaene-nachfolger.md` um.

## Regeln für jede Aufgabe

- Der Code steht vollständig da und ist ausprobiert. Übernimm ihn wörtlich, ändere sonst nichts und baue keiner späteren Aufgabe vor.
- „Suche“ und „Ersetze durch“: genau diese Stelle mit `edit` ändern. „Neue Datei“ mit `write` anlegen. „Ans Ende“: unten anfügen, nichts löschen.
- Zuerst alle Änderungen der Aufgabe machen, dann einmal `run_checks`.
- Schlägt etwas fehl, vergleiche deine Datei zuerst Zeile für Zeile mit der Aufgabe.

## Prüfung

```bash
bun run --cwd proletariallm check
bun --cwd=proletariallm test test/ui/firma
```

---

# V01 – Pläne über den Server

Suche in `proletariallm/src/client/web/firma-state.ts`:

```ts
  | { type: "firma_back"; id: string; text: string }
```

Ersetze durch:

```ts
  /** digest: die angesehene Fassung des Plans */
  | { type: "firma_plan"; an: string; datei: string; digest: string }
  /** digest: korrigierte Fassung des Plans übernehmen */
  | { type: "firma_back"; id: string; text: string; digest?: string }
```

Suche in `proletariallm/src/client/web/firma.ts`:

```ts
import { applyFirma, type FirmaEvent, type FirmaMessage, type FirmaState } from "./firma-state";
```

Ersetze durch:

```ts
import type { PlanOverview, PlanSummary } from "@/core/plan/overview";
import { applyFirma, type FirmaEvent, type FirmaMessage, type FirmaState } from "./firma-state";
```

Suche in `proletariallm/src/client/web/firma.ts`:

```ts
  diff(id: string): Promise<string> { return this.firma.diff(id); }
```

Ersetze durch:

```ts
  diff(id: string): Promise<string> { return this.firma.diff(id); }
  plans(projekt: string): Promise<PlanSummary[]> { return this.firma.plans(projekt); }
  planOverview(projekt: string, datei: string): Promise<PlanOverview> { return this.firma.planOverview(projekt, datei); }
```

Suche in `proletariallm/src/client/web/firma.ts`:

```ts
      case "firma_back": return firma.sendBack(message.id, message.text);
```

Ersetze durch:

```ts
      case "firma_plan": await firma.assignPlan(message.an, message.datei, message.digest); return;
      case "firma_back": return firma.sendBack(message.id, message.text, message.digest);
```

Suche in `proletariallm/src/client/web/server.ts`:

```ts
  readonly firma?: Pick<FirmaDesk, "snapshot" | "subscribe" | "handle" | "diff">;
```

Ersetze durch:

```ts
  readonly firma?: Pick<FirmaDesk, "snapshot" | "subscribe" | "handle" | "diff" | "plans" | "planOverview">;
```

Suche in `proletariallm/src/client/web/server.ts`:

```ts
      const design = request.method === "GET" && url.pathname.startsWith("/api/design")
```

Ersetze durch:

```ts
      if (request.method === "GET" && (url.pathname === "/api/firma/plans" || url.pathname === "/api/firma/plan") && backend.firma) {
        const projekt = url.searchParams.get("projekt") ?? "";
        try { return Response.json(url.pathname === "/api/firma/plans" ? await backend.firma.plans(projekt) : await backend.firma.planOverview(projekt, url.searchParams.get("datei") ?? "")); }
        catch (error) { return rejected(error instanceof Error ? error.message : String(error), 404); }
      }
      const design = request.method === "GET" && url.pathname.startsWith("/api/design")
```

Suche in `proletariallm/test/ui/firma-desk.test.ts`:

```ts
import { join } from "node:path";
```

Ersetze durch:

```ts
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
```

Ans Ende von `proletariallm/test/ui/firma-desk.test.ts`:

```ts
test("Server: Pläne eines Raums ansehen und vergeben, fremde Ordner nicht", async () => {
  const { desk: firma } = await desk();
  await firma.handle({ type: "firma_propose", wunsch: "Los" });
  await firma.handle({ type: "firma_adopt", projekte: {}, umzug: {} });
  await until(() => firma.snapshot().view.firma !== null);
  const [folder] = firma.snapshot().view.bekannt;
  await writeFile(join(folder, "plan.md"), "# Regeln\n\n# T01 – Eins\n\n```bash\ngit add a.txt\ngit commit -m \"feat: Eins\"\n```\n");
  const backend = { snapshot: () => emptyState(), subscribe: () => () => undefined, firma } as unknown as UiBackend;
  const ui = startUiServer(backend, { port: 0, key: "geheim" });
  ends.push(ui.stop);
  const get = (path: string, query: Record<string, string>, cookie = `plm_${ui.port}=geheim`) => fetch(`http://127.0.0.1:${ui.port}/api/firma/${path}?${new URLSearchParams(query)}`, { headers: { cookie } });
  expect(await (await get("plans", { projekt: folder })).json()).toMatchObject([{ file: "plan.md", tasks: 1, committed: 0 }]);
  const plan = (await (await get("plan", { projekt: folder, datei: "plan.md" })).json()) as { digest: string; tasks: unknown[] };
  expect(plan.tasks).toHaveLength(1);
  expect((await get("plans", { projekt: folder }, "")).status).toBe(401);
  const foreign = await get("plans", { projekt: "C:/fremd" });
  expect([foreign.status, await foreign.text()]).toEqual([404, "Dieses Projekt gehört zu keinem Raum."]);
  expect((await get("plan", { projekt: folder, datei: "../plan.md" })).status).toBe(404);
  await expect(firma.handle({ type: "firma_plan", an: "eins", datei: "plan.md", digest: "alt" })).rejects.toThrow("geändert, seit du ihn angesehen hast");
  await firma.handle({ type: "firma_plan", an: "eins", datei: "plan.md", digest: plan.digest });
  await until(() => firma.snapshot().view.auftraege[0]?.plan?.datei === "plan.md");
});
```

## Commit

```bash
git add proletariallm/src/client/web/firma-state.ts proletariallm/src/client/web/firma.ts proletariallm/src/client/web/server.ts proletariallm/test/ui/firma-desk.test.ts
git commit -m "feat(firma): Pläne über den Server ansehen und vergeben"
```

---

# V02 – Fortschritt und Planansicht

Neue Datei `proletariallm/src/client/web/ui/FirmaPlan.tsx`:

```tsx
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
```

Ans Ende von `proletariallm/src/client/web/ui/styles.css`:

```css
.plan-tasks { margin: 0; padding-left: 18px; overflow-wrap: anywhere; }
.firma .proposal h3 { margin: 0 0 8px; overflow-wrap: anywhere; }
.settings.firma label.check { display: flex; align-items: center; gap: 8px; }
.firma label.check input { width: auto; }
```

Suche in `proletariallm/src/client/web/ui/Firma.tsx`:

```tsx
import { JobDetail } from "./Jobs";
```

Ersetze durch:

```tsx
import { progressLabel } from "./FirmaPlan";
import { JobDetail } from "./Jobs";
```

Suche in `proletariallm/src/client/web/ui/Firma.tsx`:

```tsx
type Send = (message: FirmaMessage) => void;
```

Ersetze durch:

```tsx
type Send = (message: FirmaMessage) => void;
/** Bei einem Plan steht der Fortschritt davor. */
const statusLabel = (job: Job) => [progressLabel(job), ORDER_STATUS_LABELS[job.status]].filter(Boolean).join(" · ");
```

Suche in `proletariallm/src/client/web/ui/Firma.tsx`:

```tsx
        <p className="hint">{who} · {ORDER_STATUS_LABELS[job.status]}{job.runde > 1
```

Ersetze durch:

```tsx
        <p className="hint">{who} · {statusLabel(job)}{job.runde > 1
```

Suche in `proletariallm/src/client/web/ui/Firma.tsx`:

```tsx
                <span className="value">{ORDER_STATUS_LABELS[job.status]}</span>
```

Ersetze durch:

```tsx
                <span className="value">{statusLabel(job)}</span>
```

Neue Datei `proletariallm/test/ui/firma-plan.test.tsx`:

```tsx
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { PlanOffer, progressLabel } from "@/client/web/ui/FirmaPlan";
import type { PlanOverview } from "@/core/plan/overview";

const ref = { datei: "plan.md", titel: "Umbau", digest: "alt" };
const overview = (over: Partial<PlanOverview> = {}): PlanOverview => ({
  file: "plan.md", title: "Umbau", digest: "neu", checks: ["bun test"], blocker: null, resume: null,
  tasks: [{ id: "T01", title: "Eins", files: [], committed: true }, { id: "T02", title: "Zwei", files: [], committed: false }], ...over
});

test("der Fortschritt steht nur bei Plänen", () => {
  expect(progressLabel({})).toBe("");
  expect(progressLabel({ plan: ref, stand: { erledigt: 3, gesamt: 9 } })).toBe("3 von 9");
  expect(progressLabel({ plan: ref, stand: { erledigt: 3, gesamt: 9, aufgabe: "T04" } })).toBe("3 von 9 · T04");
});
test("vor dem Übergeben stehen Aufgaben, Erledigtes und Befehle da", () => {
  const offer = (plan: PlanOverview) => renderToStaticMarkup(<PlanOffer plan={plan} disabled={false} onGive={() => undefined} />);
  expect(offer(overview())).toMatch(/T01 Eins<span class="hint"> · erledigt<\/span><\/li><li>T02 Zwei<\/li>/);
  expect(offer(overview())).toContain(">bun test</pre>");
  expect(offer(overview())).toContain('<button class="primary">Plan geben');
  expect(offer(overview({ blocker: "Im Repo liegen nicht committete Änderungen" }))).toContain("Der Raum arbeitet mit dem letzten Commit.");
  expect(offer(overview({ checks: [] }))).toContain("nennt keine Prüfbefehle");
  const finished = overview();
  finished.tasks[1].committed = true;
  expect(offer(finished)).toContain('<button class="primary" disabled="">Plan geben');
});
```

## Commit

```bash
git add proletariallm/src/client/web/ui/FirmaPlan.tsx proletariallm/src/client/web/ui/Firma.tsx proletariallm/src/client/web/ui/styles.css proletariallm/test/ui/firma-plan.test.tsx
git commit -m "feat(firma): Fortschritt und Planansicht"
```

---

# V03 – Einen Plan im Raum auswählen

Suche in `proletariallm/src/client/web/ui/FirmaPlan.tsx`:

```tsx
import type { Job } from "@/core/firma/queue";
import type { PlanOverview } from "@/core/plan/overview";
```

Ersetze durch:

```tsx
import { useEffect, useState } from "react";
import type { Job } from "@/core/firma/queue";
import type { PlanOverview, PlanSummary } from "@/core/plan/overview";
import type { FirmaMessage } from "../firma-state";
import { PlanList } from "./Plans";
```

Ans Ende von `proletariallm/src/client/web/ui/FirmaPlan.tsx`:

```tsx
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
export function RoomPlans({ projekt, an, disabled, send }: { projekt: string; an: string; disabled: boolean; send: (message: FirmaMessage) => void }) {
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
        {plan.data && <PlanOffer plan={plan.data} disabled={disabled} onGive={() => give(plan.data!)} />}
      </div>
    </details>
  );
}
```

Suche in `proletariallm/src/client/web/ui/Firma.tsx`:

```tsx
import { progressLabel } from "./FirmaPlan";
```

Ersetze durch:

```tsx
import { progressLabel, RoomPlans } from "./FirmaPlan";
```

Suche in `proletariallm/src/client/web/ui/Firma.tsx`:

```tsx
 onSend={(auftrag) => send({ type: "firma_assign", an: people.some((agent) => agent.id === to) ? to : room.id, auftrag })} />
```

Ersetze durch:

```tsx
 onSend={(auftrag) => send({ type: "firma_assign", an: people.some((agent) => agent.id === to) ? to : room.id, auftrag })} />
          {room.projekt && <RoomPlans key={room.projekt} projekt={room.projekt} an={people.some((agent) => agent.id === to) ? to : room.id} disabled={disabled} send={send} />}
```

Ans Ende von `proletariallm/test/ui/firma.test.tsx`:

```tsx
test("Pläne: nur ein Raum mit Leuten nimmt sie an, der Fortschritt steht am Auftrag", () => {
  expect(show()).toContain("Fertigen Plan geben");
  expect(show({ agenten: [] })).not.toContain("Fertigen Plan geben");
  const plan = { datei: "plan.md", titel: "Umbau", digest: "x" };
  const planned = job({ status: "arbeitet", auftrag: "Plan: Umbau", plan, stand: { erledigt: 1, gesamt: 3, aufgabe: "T02" } });
  expect(show({ auftraege: [planned] })).toContain(">1 von 3 · T02 · arbeitet<");
  expect(order(planned)).toContain("1 von 3 · T02 · arbeitet");
});
```

## Commit

```bash
git add proletariallm/src/client/web/ui/FirmaPlan.tsx proletariallm/src/client/web/ui/Firma.tsx proletariallm/test/ui/firma.test.tsx
git commit -m "feat(firma): Pläne im Raum auswählen und übergeben"
```

---

# V04 – Korrigierten Plan beim Zurückgeben übernehmen

Ans Ende von `proletariallm/src/client/web/ui/FirmaPlan.tsx`:

```tsx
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
```

Suche in `proletariallm/src/client/web/ui/Firma.tsx`:

```tsx
import { progressLabel, RoomPlans } from "./FirmaPlan";
```

Ersetze durch:

```tsx
import { NewerPlan, progressLabel, RoomPlans, useNewerPlan } from "./FirmaPlan";
```

Suche in `proletariallm/src/client/web/ui/Firma.tsx`:

```tsx
export function Order({ job, run, who, disabled, returned, onRestored, send, onBack }: { job: Job; run?: UiJob; who: string;
```

Ersetze durch:

```tsx
export function Order({ job, projekt, run, who, disabled, returned, onRestored, send, onBack }: { job: Job; projekt?: string; run?: UiJob; who: string;
```

Suche in `proletariallm/src/client/web/ui/Firma.tsx`:

```tsx
  const working = WORKING.includes(job.status);
  const key = diffKey(job);
```

Ersetze durch:

```tsx
  const newer = useNewerPlan(job, projekt);
  const [useNewer, setUseNewer] = useState(true);
  const working = WORKING.includes(job.status);
  const key = diffKey(job);
```

Suche in `proletariallm/src/client/web/ui/Firma.tsx`:

```tsx
placeholder="Was soll anders werden?" /></label>
```

Ersetze durch:

```tsx
placeholder="Was soll anders werden?" /></label>
              {newer && <NewerPlan plan={newer} checked={useNewer} onChange={setUseNewer} />}
```

Suche in `proletariallm/src/client/web/ui/Firma.tsx`:

```tsx
send({ type: "firma_back", id: job.id, text: note }); setNote("");
```

Ersetze durch:

```tsx
send({ type: "firma_back", id: job.id, text: note, ...(newer && useNewer ? { digest: newer.digest } : {}) }); setNote("");
```

Suche in `proletariallm/src/client/web/ui/Firma.tsx`:

```tsx
<Order key={order.id} job={order} run=
```

Ersetze durch:

```tsx
<Order key={order.id} job={order} projekt={firma?.raeume.find((room) => room.id === order.raum)?.projekt} run=
```

Suche in `proletariallm/test/ui/firma-plan.test.tsx`:

```tsx
import { PlanOffer, progressLabel } from "@/client/web/ui/FirmaPlan";
```

Ersetze durch:

```tsx
import { NewerPlan, PlanOffer, progressLabel } from "@/client/web/ui/FirmaPlan";
```

Ans Ende von `proletariallm/test/ui/firma-plan.test.tsx`:

```tsx
test("eine neue Fassung zeigt, was sie tut, sobald sie gelten soll", () => {
  const newer = (checked: boolean) => renderToStaticMarkup(<NewerPlan plan={overview()} checked={checked} onChange={() => undefined} />);
  expect(newer(true)).toContain("Neue Fassung verwenden");
  expect(newer(true)).toContain("T02 Zwei");
  expect(newer(true)).toContain(">bun test</pre>");
  expect(newer(false)).not.toContain("T02 Zwei");
});
```

## Commit

```bash
git add proletariallm/src/client/web/ui/FirmaPlan.tsx proletariallm/src/client/web/ui/Firma.tsx proletariallm/test/ui/firma-plan.test.tsx
git commit -m "feat(firma): korrigierten Plan beim Zurückgeben übernehmen"
```
