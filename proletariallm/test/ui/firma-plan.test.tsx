import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { NewerPlan, PlanFacts, PlanOffer, progressLabel } from "@/client/web/ui/FirmaPlan";
import type { PlanOverview } from "@/core/plan/overview";

const ref = { datei: "plan.md", titel: "Umbau", digest: "alt" };
const overview = (over: Partial<PlanOverview> = {}): PlanOverview => ({
  file: "plan.md", title: "Umbau", digest: "neu", checks: ["bun test"], blocker: null, resume: null, teilbar: false, needsError: null,
  tasks: [{ id: "T01", title: "Eins", files: [], committed: true, braucht: [] }, { id: "T02", title: "Zwei", files: [], committed: false, braucht: ["T01"] }], ...over
});

test("der Fortschritt steht nur bei Plänen", () => {
  expect(progressLabel({})).toBe("");
  expect(progressLabel({ plan: ref, stand: { erledigt: 3, gesamt: 9 } })).toBe("3 von 9");
  expect(progressLabel({ plan: ref, stand: { erledigt: 3, gesamt: 9, aufgabe: "T04" } })).toBe("3 von 9 · T04");
});
test("vor dem Übergeben stehen Aufgaben, Erledigtes und Befehle da", () => {
  const offer = (plan: PlanOverview) => renderToStaticMarkup(<PlanOffer plan={plan} shared={false} disabled={false} onGive={() => undefined} />);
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

const teilbar = () => overview({
  teilbar: true,
  tasks: [
    { id: "T01", title: "Eins", files: [], committed: false, braucht: [] },
    { id: "T02", title: "Zwei", files: [], committed: false, braucht: [] },
    { id: "T03", title: "Drei", files: [], committed: false, braucht: ["T01", "T02"] }
  ]
});

test("Abhängigkeiten stehen nur bei teilbaren Plänen", () => {
  const facts = (plan: PlanOverview) => renderToStaticMarkup(<PlanFacts plan={plan} />);
  expect(facts(teilbar())).toContain('T01 Eins<span class="hint"> · sofort</span>');
  expect(facts(teilbar())).toContain('T03 Drei<span class="hint"> · braucht T01, T02</span>');
  expect(facts(overview())).not.toMatch(/braucht|sofort/);
});

test("dass der Raum sich den Plan teilt, steht nur beim Raum und teilbaren Plan", () => {
  const offer = (plan: PlanOverview, shared: boolean) => renderToStaticMarkup(<PlanOffer plan={plan} shared={shared} disabled={false} onGive={() => undefined} />);
  const satz = "Der Raum teilt sich diesen Plan.";
  expect(offer(teilbar(), true)).toContain(satz);
  expect(offer(teilbar(), false)).not.toContain(satz);
  expect(offer(overview(), true)).not.toContain(satz);
});

test("unbrauchbare Braucht-Zeilen sperren die Übergabe an Raum und Person", () => {
  const plan = overview({ needsError: "T02 braucht T09, aber diese Aufgabe gibt es im Plan nicht." });
  for (const shared of [true, false]) {
    const html = renderToStaticMarkup(<PlanOffer plan={plan} shared={shared} disabled={false} onGive={() => undefined} />);
    expect(html).toContain('<p class="error" role="alert">T02 braucht T09, aber diese Aufgabe gibt es im Plan nicht.</p>');
    expect(html).toContain('<button class="primary" disabled="">Plan geben');
  }
});
