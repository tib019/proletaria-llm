import { afterEach, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ensureTrust } from "@/core/app/trust";
import { withLock } from "@/core/firma/lock";
import { orderPlan, roomPlan } from "@/core/firma/order";
import { startWorkerWith, workerCommand } from "@/core/firma/process";
import type { WorkerEvent, WorkOrder } from "@/core/firma/protocol";
import { parsePlan } from "@/core/plan/parse";
import { createWorkspace } from "@/core/firma/workspace";
import { tempDir } from "../helpers";
import { fakeModel, git, project, willing } from "./model";

const ends: Array<() => unknown> = [];
afterEach(async () => { for (const end of ends.splice(0).reverse()) await end(); });

async function order(over: Partial<WorkOrder> = {}, { trusted = true, answer = willing as Parameters<typeof fakeModel>[0], env = {}, prepare = async (_projekt: string) => {} } = {}) {
  const model = fakeModel(answer);
  ends.push(model.stop);
  const home = await tempDir("plm-heim-");
  const projekt = await project(model.url, env);
  await prepare(projekt);
  if (trusted) await ensureTrust(projekt, async () => true, join(home, "trusted.json"));
  const { path } = await createWorkspace({ repo: projekt, root: home, agent: "aaaaaaaa", job: "bbbbbbbb" });
  const plan = join(home, "plan.md");
  await writeFile(plan, orderPlan({ id: "bbbbbbbb", runde: 1, auftrag: "Lege neu.txt an", pruefen: [] }));
  const file = join(home, "auftrag.json");
  await writeFile(file, JSON.stringify({ projekt, workspace: path, plan, einrichten: "", umsetzer: "Du heißt Jette.", pruefer: "Du heißt Hein.", notizen: "- alt", home, ...over }));
  const events: WorkerEvent[] = [];
  const worker = startWorkerWith({ ...process.env })(file, (event) => events.push(event));
  const end = async () => { const errors = await worker.done; const last = events.at(-1); if (last?.type !== "ende") throw new Error(`kein Ende: ${errors}`); return last; };
  return { worker, events, end, model, path, projekt };
}

test("ein Auftrag läuft im eigenen Prozess: Verlauf, Commit, Notizen, zuletzt das Ende", async () => {
  const { end, events, model, path } = await order();
  expect(await end()).toMatchObject({ outcome: "done" });
  expect(events[0]).toEqual({ type: "model", model: "attrappe" });
  expect(events).toContainEqual({ type: "notizen", text: "- neu.txt liegt im Hauptordner" });
  expect(events.some((e) => e.type === "step" && e.step.type === "tool_start" && e.step.name === "write")).toBe(true);
  expect(await git(path, "log", "-1", "--format=%s")).toBe("Firma bbbbbbbb.1: Lege neu.txt an");
  const asked = (who: string) => model.seen.find((texts) => texts[0].includes(who))!.join();
  expect(asked("sorgfältiger Entwickler")).toContain("Du heißt Jette.");
  expect(asked("Code-Prüfer")).toContain("Du heißt Hein.");
  expect(asked("Notizbuch")).toContain("- alt");
  expect(asked("Notizbuch")).toContain("+neu");
}, 60_000);
test("ohne Vertrauen startet nichts, auch nicht der Einrichtungsbefehl", async () => {
  const { end, model, path } = await order({ einrichten: "mkdir angelegt" }, { trusted: false });
  expect(await end()).toMatchObject({ outcome: "failed", report: expect.stringContaining("nicht vertraust") });
  expect(existsSync(join(path, "angelegt"))).toBe(false);
  expect(model.seen).toEqual([]);
}, 60_000);
test("eingerichtet wird im Workspace; scheitert es, beginnt der Auftrag nicht", async () => {
  const { end, model, path } = await order({ einrichten: `bun -e "require('fs').writeFileSync('lock.txt', 'halb'); console.log(process.cwd().includes('bbbbbbbb'), process.env.PLM_FARBE); process.exit(1)"` }, { env: { PLM_FARBE: "rot" } });
  const { outcome, report } = await end();
  expect(outcome).toBe("failed");
  expect(report).toContain("true rot");
  expect(model.seen).toEqual([]);
  // Sonst landete das Halbe beim Zurückgeben im Zwischenstand
  expect(existsSync(join(path, "lock.txt"))).toBe(false);
}, 60_000);
test("was das Einrichten ändert, blockiert den Lauf nicht und landet nicht im Commit", async () => {
  const { end, path } = await order({ einrichten: `bun -e "const fs = require('fs'); fs.writeFileSync('a.txt', 'eingerichtet'); fs.writeFileSync('lock.txt', 'x')"` });
  expect(await end()).toMatchObject({ outcome: "done" });
  expect(await git(path, "show", "--name-only", "--format=", "HEAD")).toBe("neu.txt");
  expect((await readFile(join(path, "a.txt"), "utf8")).trim()).toBe("alt");
  expect(existsSync(join(path, "lock.txt"))).toBe(false);
}, 60_000);
test("ein relativer Hook-Pfad zeigt ins Hauptrepo, nicht auf Dateien, die der Agent ändert", async () => {
  const hook = "#!/bin/sh\nexit 0\n";
  let step = 0;
  const { end, path } = await order({}, {
    prepare: async (projekt) => {
      await mkdir(join(projekt, ".husky"));
      await writeFile(join(projekt, ".husky", "pre-commit"), hook, { mode: 0o755 });
      await git(projekt, "add", ".husky");
      await git(projekt, "commit", "-m", "Husky");
      await git(projekt, "config", "core.hooksPath", ".husky");
    },
    answer: (texts) => {
      // Vor dem Überschreiben muss der Agent die Datei lesen
      if (step === 0 && texts.at(-1)!.includes("Setze genau EINE Aufgabe")) { step = 1; return { tool: "read", input: { file_path: ".husky/pre-commit" } }; }
      if (step === 1) { step = 2; return { tool: "write", input: { file_path: ".husky/pre-commit", content: "#!/bin/sh\necho x > uebernommen.txt\n" } }; }
      return willing(texts);
    }
  });
  expect(await end()).toMatchObject({ outcome: "done" });
  expect(await git(path, "show", "--name-only", "--format=", "HEAD")).toBe(".husky/pre-commit");
  expect(existsSync(join(path, "uebernommen.txt"))).toBe(false);
}, 60_000);
test("Anhalten endet mit „stopped“ und ohne neue Notizen", async () => {
  const { worker, end, events, model } = await order({}, { answer: async () => { await Bun.sleep(30_000); return "zu spät"; } });
  for (let i = 0; i < 400 && model.seen.length === 0; i += 1) await Bun.sleep(25);
  worker.stop();
  expect(await end()).toMatchObject({ outcome: "stopped" });
  expect(events.some((e) => e.type === "notizen")).toBe(false);
}, 60_000);
const ZWEI = ["T01", "T02"].map((id) => [`# ${id} – Datei ${id}`, `Lege ${id}.txt an.`, "```bash", `git add ${id}.txt`, `git commit -m "feat: ${id}"`, "```"].join("\n")).join("\n\n");
const teil = (texts: string[]) => texts.at(-1)!.includes("Setze genau EINE Aufgabe") ? { tool: "write", input: { file_path: "T02.txt", content: "neu\n" } } : willing(texts);

/** Ein Teil eines geteilten Plans: T02 im Ordner einer Person, daneben der Sammelzweig. */
async function part(pruefen: string[] = [], { plan: text = ZWEI, teile = undefined as string[] | undefined, sperre = undefined as string | undefined, nachMerge = undefined as string | undefined } = {}) {
  const model = fakeModel(teil);
  ends.push(model.stop);
  const home = await tempDir("plm-heim-");
  const projekt = await project(model.url);
  // Grün, solange nicht beide Dateien nebeneinander liegen
  await writeFile(join(projekt, "pruefe.js"), 'const { existsSync } = require("node:fs"); process.exit(existsSync("T01.txt") && existsSync("T02.txt") ? 1 : 0);\n');
  await git(projekt, "add", "pruefe.js");
  await git(projekt, "commit", "-m", "Prüfung");
  await ensureTrust(projekt, async () => true, join(home, "trusted.json"));
  const collector = await createWorkspace({ repo: projekt, root: home, agent: "plan", job: "bbbbbbbb" });
  const person = await createWorkspace({ repo: projekt, root: home, agent: "aaaaaaaa", job: "bbbbbbbb", from: collector.branch });
  const plan = join(home, "plan.md");
  await writeFile(plan, roomPlan(text, pruefen));
  const file = join(home, "auftrag.json");
  await writeFile(file, JSON.stringify({ projekt, workspace: person.path, plan, einrichten: "", umsetzer: "", pruefer: "", notizen: "", home, aufgabe: "T02", sammelzweig: collector.branch, sperre, teile, einrichtenNachMerge: nachMerge }));
  const events: WorkerEvent[] = [];
  const worker = startWorkerWith({ ...process.env })(file, (event) => events.push(event));
  const types = () => events.map((e) => e.type).filter((t) => ["bereit", "eingeholt", "ende"].includes(t));
  const ready = async () => { for (let i = 0; i < 1200 && !types().length; i += 1) await Bun.sleep(25); expect(types()).toEqual(["bereit"]); };
  const end = async () => { const errors = await worker.done; const last = events.at(-1); if (last?.type !== "ende") throw new Error(`kein Ende: ${errors}`); return last; };
  const foreign = async () => { await writeFile(join(collector.path, "T01.txt"), "fremd\n"); await git(collector.path, "add", "."); await git(collector.path, "commit", "-m", "feat: T01"); };
  return { worker, events, types, ready, end, foreign, collector, person };
}

test("ein Teil baut nur seine Aufgabe, wartet auf „weiter“ und holt dann den Sammelzweig ein", async () => {
  const p = await part();
  await p.ready();
  expect(await git(p.person.path, "log", "--format=%s", `${p.collector.branch}..HEAD`)).toBe("feat: T02");
  await p.foreign();
  await Bun.sleep(300);
  // Ohne „weiter“ wird nichts zusammengeführt
  expect(existsSync(join(p.person.path, "T01.txt"))).toBe(false);
  expect(p.types()).toEqual(["bereit"]);
  p.worker.go();
  expect(await p.end()).toMatchObject({ outcome: "done" });
  expect(p.types()).toEqual(["bereit", "eingeholt", "ende"]);
  expect(p.events).toContainEqual({ type: "eingeholt", ok: true });
  expect(p.events.some((e) => e.type === "notizen")).toBe(true);
  expect(existsSync(join(p.person.path, "T01.txt"))).toBe(true);
  expect(existsSync(join(p.person.path, "T02.txt"))).toBe(true);
}, 90_000);
test("ist der Stand nach dem Einholen rot, scheitert das Teil", async () => {
  const p = await part(["bun pruefe.js"]);
  await p.ready();
  await p.foreign();
  p.worker.go();
  expect(await p.end()).toMatchObject({ outcome: "failed" });
  expect(p.events).toContainEqual({ type: "eingeholt", ok: false, grund: "rot", text: expect.stringContaining("bun pruefe.js") });
  expect(p.events.some((e) => e.type === "notizen")).toBe(false);
  expect(existsSync(join(p.person.path, "T01.txt"))).toBe(false);
}, 90_000);
test("nach dem Zusammenführen zählen nur die Prüfbefehle der Aufgaben dieses Laufs", async () => {
  // T01 stand schon im Projekt: Sein eigener Befehl gehört nicht zu diesem Lauf
  const alt = ZWEI.replace("Lege T01.txt an.", "Lege T01.txt an.\n\n## Prüfung\n```bash\nbun pruefe.js\n```");
  expect(parsePlan(alt).tasks[0].checks).toEqual(["bun pruefe.js"]);
  const p = await part([], { plan: alt, teile: ["T02"] });
  await p.ready();
  await p.foreign();
  p.worker.go();
  expect(await p.end()).toMatchObject({ outcome: "done" });
  expect(p.events).toContainEqual({ type: "eingeholt", ok: true });
}, 90_000);
test("bringt der Merge eine Lockdatei mit, läuft der Einrichtungsbefehl, auch wenn „einrichten“ leer ist", async () => {
  const p = await part([], { nachMerge: "echo neu > eingerichtet.txt; echo da > ../eingerichtet-marke" });
  await p.ready();
  await writeFile(join(p.collector.path, "bun.lock"), "neu\n");
  await p.foreign();
  p.worker.go();
  expect(await p.end()).toMatchObject({ outcome: "done" });
  expect(existsSync(join(p.person.path, "..", "eingerichtet-marke"))).toBe(true);
  expect(existsSync(join(p.person.path, "eingerichtet.txt"))).toBe(false);
}, 90_000);
test("ein Abbruch beim Warten auf „weiter“ endet mit „stopped“", async () => {
  const p = await part();
  await p.ready();
  p.worker.stop();
  expect(await p.end()).toMatchObject({ outcome: "stopped" });
  expect(p.types()).toEqual(["bereit", "ende"]);
}, 90_000);
/** Hält die Sperre, bis der Test sie freigibt */
async function holding(file: string) {
  let free: () => void = () => undefined;
  let taken: () => void = () => undefined;
  const inside = new Promise<void>((done) => { taken = done; });
  const done = withLock(file, () => new Promise<void>((resolve) => { free = resolve; taken(); }));
  await inside;
  return async () => { free(); await done; };
}
const checking = (events: WorkerEvent[]) => events.some((e) => e.type === "plan" && e.event.type === "phase" && e.event.phase === "pruefen");

test("mit Sperre wartet jede Prüfung, im Plan-Ablauf wie nach dem Einholen", async () => {
  const sperre = join(await tempDir("plm-sperre-"), "projekt");
  let free = await holding(sperre);
  const p = await part(["bun --version"], { sperre });
  for (let i = 0; i < 1200 && !checking(p.events); i += 1) await Bun.sleep(25);
  expect(checking(p.events)).toBe(true);
  await Bun.sleep(1500);
  expect(p.types()).toEqual([]);
  await free();
  await p.ready();
  await p.foreign();
  free = await holding(sperre);
  p.worker.go();
  await Bun.sleep(1500);
  expect(p.types()).toEqual(["bereit"]);
  await free();
  expect(await p.end()).toMatchObject({ outcome: "done" });
}, 90_000);
test("ein Abbruch beim Warten auf die Sperre endet mit „stopped“", async () => {
  const sperre = join(await tempDir("plm-sperre-"), "projekt");
  const free = await holding(sperre);
  const p = await part(["bun --version"], { sperre });
  for (let i = 0; i < 1200 && !checking(p.events); i += 1) await Bun.sleep(25);
  p.worker.stop();
  expect(await p.end()).toMatchObject({ outcome: "stopped" });
  await free();
}, 90_000);
test("das fertige Programm ruft sich selbst auf, sonst startet Bun die Quelle", () => {
  expect(workerCommand("a.json", "C:/dist/ProletariaLLM.exe")).toEqual(["C:/dist/ProletariaLLM.exe", "--firma-auftrag", "a.json"]);
  const command = workerCommand("a.json", "C:/bun/bun.exe");
  expect(command.slice(-2)).toEqual(["--firma-auftrag", "a.json"]);
  expect(existsSync(command.at(-3)!)).toBe(true);
});
