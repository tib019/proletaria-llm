import { expect, test } from "bun:test";
import { roomPlan } from "@/core/firma/order";
import { parsePlan } from "@/core/plan/parse";

const F = "```";
const PLAN = `# Regeln
- Kurz bleiben.

# T01 – Erste Aufgabe
Schreib etwas.

${F}bash
git add a.txt
git commit -m "feat: Eins"
${F}

# T02 – Zweite Aufgabe
Schreib noch etwas.

${F}bash
git add b.txt
git commit -m "feat: Zwei"
${F}
`;

test("Prüfbefehle des Projekts gelten auch für einen fertigen Plan", () => {
  expect(roomPlan(PLAN, [])).toBe(PLAN);
  for (const text of [PLAN, `\uFEFF${PLAN}`, PLAN.replaceAll("\n", "\r\n")]) {
    const plan = parsePlan(roomPlan(text, ["bun test"]));
    expect(plan.checks).toEqual(["bun test"]);
    expect(plan.tasks).toEqual(parsePlan(PLAN).tasks);
  }
});
