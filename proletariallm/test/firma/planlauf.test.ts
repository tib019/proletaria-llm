import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { roomPlan } from "@/core/firma/order";
import { inPlan, nextStand } from "@/core/firma/queue";
import { setAside } from "@/core/firma/workspace";
import { parsePlan } from "@/core/plan/parse";
import { tempDir } from "../helpers";
import { git, project } from "./model";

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

test("Halbfertiges wird gesichert und lässt sich wieder anwenden", async () => {
  const dir = await project("http://127.0.0.1:1/v1");
  const file = join(await tempDir("plm-diff-"), "runde-1.diff");
  const bytes = Buffer.from([0, 1, 2, 255, 0, 10]);
  await writeFile(join(dir, "a.txt"), "anders\n");
  await writeFile(join(dir, "neu.txt"), "neu\n");
  await writeFile(join(dir, "bild.bin"), bytes);
  await setAside({ path: dir }, file);
  expect((await readFile(join(dir, "a.txt"), "utf8")).trim()).toBe("alt");
  expect(existsSync(join(dir, "neu.txt"))).toBe(false);
  await setAside({ path: dir }, file);
  await git(dir, "apply", file);
  expect((await readFile(join(dir, "a.txt"), "utf8")).trim()).toBe("anders");
  expect(await readFile(join(dir, "bild.bin"))).toEqual(bytes);
});

test("Der Stand zählt mit, auch nach einer Unterbrechung", () => {
  let stand = nextStand({ erledigt: 0, gesamt: 3 }, { type: "start", file: "p.md", tasks: [{ id: "T02", title: "b" }, { id: "T03", title: "c" }], at: 1 });
  expect(stand).toEqual({ erledigt: 1, gesamt: 3 });
  stand = nextStand(stand, { type: "phase", task: "T02", phase: "umsetzen", attempt: 0, at: 2 });
  stand = nextStand(stand, { type: "problem", task: "T02", text: "rot", at: 3 });
  expect(stand).toEqual({ erledigt: 1, gesamt: 3, aufgabe: "T02" });
  expect(nextStand(stand, { type: "done", task: "T02", commit: "abc", at: 4 }).erledigt).toBe(2);
  const plan = { datei: "p.md", titel: "P", digest: "x" };
  expect([inPlan({}), inPlan({ plan }), inPlan({ plan: { ...plan, fertig: true } })]).toEqual([false, true, false]);
});
