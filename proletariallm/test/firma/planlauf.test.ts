import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { roomPlan } from "@/core/firma/order";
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
