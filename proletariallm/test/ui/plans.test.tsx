import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { PlanEvent } from "@/core/plan/events";
import type { PlanOverview } from "@/core/plan/overview";
import { applyEvent, emptyState, type UiState } from "@/client/web/state";
import { PlanDetail, PlanList, startRange } from "@/client/web/ui/Plans";
import { formatDuration, phaseLabel } from "@/client/web/ui/labels";

const plan: PlanOverview = {
  file: "PLAN.md", title: "Vorhaben", digest: "d", checks: ["bun test"], blocker: null, resume: null, teilbar: false, needsError: null,
  tasks: [{ id: "T01", title: "Eins", files: ["a.ts"], committed: true, braucht: [] }, { id: "T02", title: "Zwei", files: ["b.ts"], committed: false, braucht: ["T01"] }]
};
const play = (...events: PlanEvent[]) => events.reduce<UiState>((s, event) => applyEvent(s, { type: "plan", event }), emptyState());
const detail = (state: UiState, over: Partial<PlanOverview> = {}) => renderToStaticMarkup(<PlanDetail plan={{ ...plan, ...over }} state={state} send={() => undefined} />);
const START: PlanEvent = { type: "start", file: "PLAN.md", tasks: [{ id: "T02", title: "Zwei" }], at: 0 };

test("Liste nennt Titel und Fortschritt", () => {
  const page = renderToStaticMarkup(<PlanList plans={[{ file: "PLAN.md", title: "Vorhaben", tasks: 2, committed: 1 }, { file: "B.md", title: "B", tasks: 1, committed: 1 }]} current="PLAN.md" onSelect={() => undefined} />);
  expect(page).toContain("1 von 2 erledigt");
  expect(page).toContain("fertig");
  expect(page).toContain('aria-current="true"');
  expect(renderToStaticMarkup(<PlanList plans={[]} current="" onSelect={() => undefined} />)).toContain("Keine Pläne");
});
test("vor dem Start: Aufgaben, Prüfbefehle und was mit Git passiert", () => {
  const page = detail(emptyState());
  for (const text of ["T01", "Eins", "bun test", "lokal committet, nichts wird gepusht", "Starten"]) expect(page).toContain(text);
});
test("ein Hindernis steht da und sperrt den Start, alles Erledigte auch", () => {
  const blocked = detail(emptyState(), { blocker: "Im Repo liegen nicht committete Änderungen" });
  expect(blocked).toContain("nicht committete Änderungen");
  expect(blocked).toMatch(/<button[^>]*disabled=""[^>]*>Starten/);
  expect(detail(emptyState(), { tasks: [plan.tasks[0]] })).not.toContain("Starten");
});
test("eine unterbrochene Aufgabe wird fortgesetzt", () => {
  expect(detail(emptyState(), { resume: "T02" })).toContain("Bei T02 fortsetzen");
});
test("im Lauf: Phase, Korrektur, Beanstandung und Anhalten", () => {
  const page = detail(play(START, { type: "problem", task: "T02", text: "Test rot", at: 1 }, { type: "phase", task: "T02", phase: "begutachten", attempt: 1, at: 2 }));
  for (const text of ["Prüfer liest", "Korrektur 1 von 2", "Test rot", "Anhalten"]) expect(page).toContain(text);
  expect(page).not.toContain("Starten");
});
test("nach dem Lauf stehen Dauer, Commit und Bericht da", () => {
  const page = detail(play(START, { type: "phase", task: "T02", phase: "umsetzen", attempt: 0, at: 0 }, { type: "done", task: "T02", commit: "abc1234", at: 372_000 }, { type: "end", file: "PLAN.md", outcome: "done", report: "Fertig: T02.", at: 372_001 }));
  for (const text of ["6 min", "abc1234", "Fertig: T02."]) expect(page).toContain(text);
});
test("ein anderer laufender Plan ändert diese Ansicht nicht", () => {
  const page = detail(play({ ...START, file: "ANDERER.md" }));
  expect(page).not.toContain("Anhalten");
  expect(page).toMatch(/<button[^>]*disabled=""[^>]*>Starten/);
});
test("Dauer und Phasen in Worten", () => {
  expect([formatDuration(42), formatDuration(372), formatDuration(7500)]).toEqual(["42 s", "6 min", "2 h 5 min"]);
  expect([phaseLabel("umsetzen"), phaseLabel("pruefen"), phaseLabel("begutachten")]).toEqual(["Wird umgesetzt", "Prüfbefehle laufen", "Prüfer liest"]);
});
test("gestartet wird genau die Auswahl, auch wenn der Server mehr Aufgaben für offen hält", () => {
  const [one, two] = [{ ...plan.tasks[0], committed: false }, plan.tasks[1]];
  expect(startRange([one, two], [one, two])).toBeUndefined();
  expect(startRange([one, two], [two])).toBe("T02");
  expect(startRange([one, two, { ...two, id: "T03" }], [one, two])).toBe("T01-T02");
});
