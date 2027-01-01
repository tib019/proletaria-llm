import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { roomPlan } from "@/core/firma/order";
import { inPlan, nextStand } from "@/core/firma/queue";
import { setAside } from "@/core/firma/workspace";
import { parsePlan } from "@/core/plan/parse";
import { tempDir } from "../helpers";
import { Firma } from "@/core/firma/firma";
import type { WorkerEvent } from "@/core/firma/protocol";
import type { PlanEvent } from "@/core/plan/events";
import { planDigest } from "@/core/plan/overview";
import { git, project } from "./model";
import { office } from "./office";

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

/** Ein Büro, dessen Raum „eins“ gerade den Plan bekommen hat. */
async function planned() {
  const o = await office();
  await writeFile(join(o.folders[0], "plan.md"), PLAN);
  const { id } = await o.firma.assignPlan("eins", "plan.md", planDigest(PLAN));
  return { ...o, id, first: await o.run(1) };
}
type Run = { emit(event: WorkerEvent): void };
const tell = (run: Run, ...events: PlanEvent[]) => { for (const event of events) run.emit({ type: "plan", event }); };
const start = (...ids: string[]): PlanEvent => ({ type: "start", file: "plan.md", tasks: ids.map((id) => ({ id, title: id })), at: 1 });
const phase = (task: string, attempt = 0): PlanEvent => ({ type: "phase", task, phase: "umsetzen", attempt, at: 1 });
const done = (task: string): PlanEvent => ({ type: "done", task, commit: "abc", at: 1 });
const lastCommits = (dir: string) => Bun.spawnSync(["git", "-C", dir, "log", "--format=%s"]).stdout.toString();

test("Ein Plan läuft Aufgabe für Aufgabe und wird als Ganzes abgenommen", async () => {
  const { firma, folders, id, first, commit, wait } = await planned();
  expect(parsePlan(first.plan).tasks.map((task) => task.id)).toEqual(["T01", "T02"]);
  tell(first, start("T01", "T02"), phase("T01"), phase("T01", 2), done("T01"), phase("T02", 1));
  await commit(first.order, "eins\n", "eins.txt");
  await Bun.sleep(100);
  expect((await firma.view()).auftraege[0].stand).toEqual({ erledigt: 1, gesamt: 2, aufgabe: "T02" });
  await commit(first.order, "zwei\n", "zwei.txt");
  tell(first, done("T02"));
  first.end("done");
  const job = await wait(id, "zur_abnahme");
  expect(job.stand).toEqual({ erledigt: 2, gesamt: 2 });
  expect(job.plan?.fertig).toBe(true);
  expect((await firma.view()).agenten[0].akte.nachbesserungen).toBe(3);
  await firma.accept(id);
  expect(existsSync(join(folders[0], "eins.txt")) && existsSync(join(folders[0], "zwei.txt"))).toBe(true);
});

test("Nach dem Neustart geht es mit demselben Plan im selben Workspace weiter", async () => {
  const { firma, deps, id, first, commit, run, wait } = await planned();
  tell(first, start("T01", "T02"), phase("T01"), done("T01"), phase("T02"));
  await commit(first.order, "eins\n", "eins.txt");
  firma.stop(id);
  await wait(id, "angehalten");
  const again = new Firma(deps);
  await again.load();
  await again.resume(id);
  const second = await run(2);
  expect(second.order.plan).toBe(first.order.plan);
  expect(second.order.workspace).toBe(first.order.workspace);
  expect(lastCommits(second.order.workspace)).toContain("Arbeit");
  second.end("stopped");
  await again.close();
});

test("Ein bestandener Plan kommt als eine Aufgabe zurück", async () => {
  const { firma, id, first, commit, run, wait } = await planned();
  await commit(first.order);
  tell(first, start("T01", "T02"), phase("T01"));
  first.end("done");
  await wait(id, "zur_abnahme");
  await firma.sendBack(id, "Mach die Schrift größer.");
  const second = await run(2);
  expect(parsePlan(second.plan).tasks.map((task) => task.id)).toEqual(["A1"]);
  expect(second.plan).toContain("Mach die Schrift größer.");
  tell(second, start("A1"), phase("A1"));
  second.end("done");
  expect((await wait(id, "zur_abnahme")).stand).toEqual({ erledigt: 2, gesamt: 2 });
});

test("Zurückgeben mitten im Plan: Fertiges bleibt, Angefangenes beginnt sauber", async () => {
  const { firma, root, id, first, commit, run, wait } = await planned();
  tell(first, start("T01", "T02"), phase("T01"), done("T01"), phase("T02"));
  await commit(first.order, "eins\n", "eins.txt");
  await writeFile(join(first.order.workspace, "halb.txt"), "halbfertig\n");
  first.end("failed", "Test rot");
  await wait(id, "gescheitert");
  await firma.sendBack(id, "Nimm die kurze Form.");
  const { order } = await run(2);
  expect(existsSync(join(order.workspace, "eins.txt"))).toBe(true);
  expect(existsSync(join(order.workspace, "halb.txt"))).toBe(false);
  expect(await readFile(join(root, "auftraege", id, "runde-1.diff"), "utf8")).toContain("+halbfertig");
  for (const text of ["Rückmeldung zu T02", "Nimm die kurze Form.", "Test rot", "+halbfertig"]) expect(order.umsetzer).toContain(text);
  expect(order.pruefer).toContain("Nimm die kurze Form.");
  expect(order.pruefer).not.toContain("Test rot");
  expect(order.pruefer).not.toContain("halbfertig");
});

test("Der Hinweis fällt weg, sobald seine Aufgabe bestanden ist", async () => {
  const { firma, id, first, run, wait } = await planned();
  tell(first, start("T01", "T02"), phase("T01"));
  first.end("failed", "Test rot");
  await wait(id, "gescheitert");
  await firma.sendBack(id, "Nimm die kurze Form.");
  const second = await run(2);
  tell(second, start("T01", "T02"), phase("T01"), done("T01"), phase("T02"));
  second.end("stopped");
  await wait(id, "angehalten");
  await firma.resume(id);
  expect((await run(3)).order.umsetzer).not.toContain("Nimm die kurze Form.");
});

test("Zurückgeben mit korrigiertem Plan: nur in der angesehenen Fassung", async () => {
  const { firma, root, folders, id, first, run, wait } = await planned();
  tell(first, start("T01", "T02"), phase("T01"), done("T01"), phase("T02"));
  first.end("failed", "Plan falsch");
  await wait(id, "gescheitert");
  const fixed = `${PLAN}\n# T03 – Dritte Aufgabe\nNoch etwas.\n\n${F}bash\ngit add c.txt\ngit commit -m "feat: Drei"\n${F}\n`;
  await writeFile(join(folders[0], "plan.md"), fixed);
  await expect(firma.sendBack(id, "", "0".repeat(64))).rejects.toThrow("geändert, seit du ihn angesehen hast");
  expect((await firma.view()).auftraege[0].status).toBe("gescheitert");
  expect(await readFile(join(root, "auftraege", id, "plan.md"), "utf8")).toBe(PLAN);
  await firma.sendBack(id, "", planDigest(fixed));
  expect((await run(2)).plan).toBe(fixed);
  const job = (await firma.view()).auftraege[0];
  expect(job.stand?.gesamt).toBe(3);
  expect(job.plan?.digest).toBe(planDigest(fixed));
});

test("Bei einem Konflikt geht von einem Plan nichts verloren", async () => {
  const { firma, folders, id, first, commit, wait } = await planned();
  await commit(first.order, "vom Agenten\n", "a.txt");
  tell(first, start("T01", "T02"), phase("T01"));
  first.end("done");
  await wait(id, "zur_abnahme");
  await writeFile(join(folders[0], "a.txt"), "von Hand\n");
  await git(folders[0], "commit", "-am", "Von Hand");
  await expect(firma.accept(id)).rejects.toThrow("Sie bleibt im Branch firma/");
  const [job] = (await firma.view()).auftraege;
  expect(job.status).toBe("zur_abnahme");
  expect(existsSync(first.order.workspace)).toBe(true);
  await git(folders[0], "merge", "-X", "theirs", "--no-edit", job.workspace!.branch);
  await firma.accept(id);
  expect((await firma.view()).auftraege[0].status).toBe("fertig");
});

test("Ein Doppelklick übergibt den Plan nur einmal", async () => {
  const { firma, folders, state } = await office();
  state.free = false;
  await writeFile(join(folders[0], "plan.md"), PLAN);
  const give = () => firma.assignPlan("eins", "plan.md", planDigest(PLAN));
  const results = await Promise.allSettled([give(), give()]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect((await firma.view()).auftraege).toHaveLength(1);
});
