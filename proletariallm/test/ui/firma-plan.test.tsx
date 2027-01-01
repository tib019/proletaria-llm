import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { NewerPlan, PlanOffer, progressLabel } from "@/client/web/ui/FirmaPlan";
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

test("eine neue Fassung zeigt, was sie tut, sobald sie gelten soll", () => {
  const newer = (checked: boolean) => renderToStaticMarkup(<NewerPlan plan={overview()} checked={checked} onChange={() => undefined} />);
  expect(newer(true)).toContain("Neue Fassung verwenden");
  expect(newer(true)).toContain("T02 Zwei");
  expect(newer(true)).toContain(">bun test</pre>");
  expect(newer(false)).not.toContain("T02 Zwei");
});
