import { expect, test } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { inspectPlan, listPlans } from "@/core/plan/overview";
import { runProcess } from "@/runtime/tools/core/util";
import { tempDir } from "../helpers";

const F = "```";
const task = (id: string, file: string) => `# ${id} – Datei ${file}\n${F}bash\ngit add ${file}\ngit commit -m "feat: ${file}"\n${F}\n`;
const PLAN = `# Mein Vorhaben\n## Prüfung\n${F}bash\nbun test\n${F}\n${task("T01", "a.ts")}${task("T02", "b.ts")}`;

async function project() {
  const cwd = await tempDir();
  const git = (...args: string[]) => runProcess("git", ["-C", cwd, ...args]);
  await git("init", "-q"); await git("config", "user.name", "t"); await git("config", "user.email", "t@example.invalid");
  await mkdir(join(cwd, "docs", "plans"), { recursive: true });
  await mkdir(join(cwd, "node_modules", "x"), { recursive: true });
  await writeFile(join(cwd, ".gitignore"), "node_modules\n");
  await writeFile(join(cwd, "docs", "plans", "PLAN.md"), PLAN);
  await writeFile(join(cwd, "node_modules", "x", "PLAN.md"), PLAN);
  await writeFile(join(cwd, "README.md"), "# Projekt\n\n## A1 – nur eine Überschrift\n");
  await git("add", "."); await git("commit", "-qm", "start");
  return { cwd, git };
}

test("findet Pläne im Ordner, aber keine gewöhnlichen Texte und nichts aus node_modules", async () => {
  const { cwd } = await project();
  expect(await listPlans(cwd)).toEqual([{ file: "docs/plans/PLAN.md", title: "Mein Vorhaben", tasks: 2, committed: 0 }]);
});
test("zeigt Aufgaben, Prüfbefehle und was schon committet ist", async () => {
  const { cwd, git } = await project();
  await writeFile(join(cwd, "a.ts"), "1"); await git("add", "."); await git("commit", "-qm", "feat: a.ts");
  const plan = await inspectPlan(cwd, "docs/plans/PLAN.md");
  expect(plan).toMatchObject({ file: "docs/plans/PLAN.md", checks: ["bun test"], blocker: null, resume: null, teilbar: false, needsError: null });
  expect(plan.tasks).toEqual([
    { id: "T01", title: "Datei a.ts", files: ["a.ts"], committed: true, braucht: [] },
    { id: "T02", title: "Datei b.ts", files: ["b.ts"], committed: false, braucht: ["T01"] }
  ]);
  expect((await listPlans(cwd))[0].committed).toBe(1);
});
test("offene Änderungen stehen als Hindernis da, die Kennung folgt dem Inhalt", async () => {
  const { cwd } = await project();
  const before = await inspectPlan(cwd, "docs/plans/PLAN.md");
  await writeFile(join(cwd, "docs", "plans", "PLAN.md"), `${PLAN}\n`);
  const after = await inspectPlan(cwd, "docs/plans/PLAN.md");
  expect(after.digest).not.toBe(before.digest);
  expect(after.blocker).toContain("docs/plans/PLAN.md");
});
test("nur gelistete Pläne lassen sich ansehen", async () => {
  const { cwd } = await project();
  for (const file of ["../PLAN.md", "README.md", "node_modules/x/PLAN.md", join(cwd, "docs/plans/PLAN.md")]) {
    await expect(inspectPlan(cwd, file)).rejects.toThrow("Plan nicht gefunden");
  }
});
test("nennt Abhängigkeiten, wenn der Plan sie angibt", async () => {
  const { cwd } = await project();
  await writeFile(join(cwd, "docs", "plans", "PLAN.md"), PLAN.replace("# T02 – Datei b.ts\n", "# T02 – Datei b.ts\nBraucht: nichts\n"));
  const plan = await inspectPlan(cwd, "docs/plans/PLAN.md");
  expect(plan).toMatchObject({ teilbar: true, needsError: null });
  expect(plan.tasks.map((t) => t.braucht)).toEqual([[], []]);
});
test("meldet unbrauchbare Abhängigkeiten getrennt vom Hindernis", async () => {
  const { cwd, git } = await project();
  await writeFile(join(cwd, "docs", "plans", "PLAN.md"), PLAN.replace("# T02 – Datei b.ts\n", "# T02 – Datei b.ts\nBraucht: T09\n"));
  await git("commit", "-qam", "plan");
  const plan = await inspectPlan(cwd, "docs/plans/PLAN.md");
  expect(plan).toMatchObject({ teilbar: false, blocker: null });
  expect(plan.needsError).toContain("T09");
});
