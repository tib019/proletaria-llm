import { expect, test } from "bun:test";
import type { PlanEvent } from "@/core/plan/events";
import { applyEvent, emptyState, planSteps, type UiEvent, type UiState } from "@/client/web/state";

const plan = (event: PlanEvent): UiEvent => ({ type: "plan", event });
const START = plan({ type: "start", file: "PLAN.md", tasks: [{ id: "T01", title: "Eins" }, { id: "T02", title: "Zwei" }], at: 0 });
const phase = (task: string, attempt: number, at: number) => plan({ type: "phase", task, phase: "umsetzen", attempt, at });
const step = (name: string, output = "ok"): UiEvent[] => [{ type: "tool_start", name, input: { file_path: "a.ts" } }, { type: "tool_end", status: "completed", output }];
const play = (events: UiEvent[], from: UiState = emptyState()) => events.reduce(applyEvent, from);

test("Aufgaben gehen von offen über laufend zu fertig, mit Dauer, Korrektur und Commit", () => {
  const running = play([START, phase("T01", 0, 1000), plan({ type: "problem", task: "T01", text: "Test rot", at: 2000 }), phase("T01", 1, 3000)]);
  expect(running.plan).toMatchObject({ file: "PLAN.md", running: true, outcome: null });
  expect(running.plan!.tasks).toMatchObject([{ id: "T01", status: "running", phase: "umsetzen", attempt: 1, problems: ["Test rot"] }, { id: "T02", status: "open" }]);
  const done = play([plan({ type: "done", task: "T01", commit: "abc1234", at: 61_000 })], running);
  expect(done.plan!.tasks[0]).toMatchObject({ status: "done", seconds: 60, commit: "abc1234" });
});
test("Ende: angehalten und gescheitert sind verschieden, der Bericht bleibt", () => {
  for (const outcome of ["stopped", "failed"] as const) {
    const state = play([START, phase("T01", 0, 0), plan({ type: "end", file: "PLAN.md", outcome, report: "Grund", at: 5 })]);
    expect(state.plan).toMatchObject({ running: false, outcome, report: "Grund" });
    expect(state.plan!.tasks.map((t) => t.status)).toEqual([outcome, "open"]);
  }
});
test("ein abgelehnter Start ersetzt einen alten Lauf und zeigt den Grund", () => {
  const old = play([START, plan({ type: "end", file: "PLAN.md", outcome: "done", report: "Fertig", at: 1 })]);
  const refused = play([plan({ type: "end", file: "B.md", outcome: "failed", report: "offene Änderungen", at: 2 })], old);
  expect(refused.plan).toMatchObject({ file: "B.md", running: false, tasks: [], report: "offene Änderungen" });
});
test("endet der Auftrag ohne Meldung des Plans, läuft er auch in der Anzeige nicht weiter", () => {
  const state = play([START, phase("T01", 0, 0), { type: "turn_end" }]);
  expect(state.plan).toMatchObject({ running: false, outcome: "failed" });
  expect(state.plan!.tasks[0].status).toBe("failed");
});
test("Schritte gehören zu ihrer Aufgabe und nur zu diesem Lauf", () => {
  const state = play([...step("T01 Umsetzer: read"), START, ...step("T01 Umsetzer: edit"), ...step("T01 Prüfer: read"), ...step("T010 Umsetzer: read"), ...step("read")]);
  expect(planSteps(state, "T01").map((s) => s.name)).toEqual(["T01 Umsetzer: edit", "T01 Prüfer: read"]);
});
test("fertige Aufgaben behalten nur kurze Ausgaben", () => {
  const long = "x".repeat(15_000);
  const state = play([START, phase("T01", 0, 0), ...step("T01 Umsetzer: read", long), ...step("read", long), plan({ type: "done", task: "T01", commit: "a", at: 1 })]);
  expect(planSteps(state, "T01")[0].output.length).toBeLessThan(1100);
  expect(state.items.at(-1)).toMatchObject({ output: long });
});
test("ein Aufruf ohne Eingaben hat keine leere Klammer als Kurzfassung", () => {
  expect(play([{ type: "tool_start", name: "T01 Umsetzer: run_checks", input: {} }]).items[0]).toMatchObject({ summary: "" });
});
