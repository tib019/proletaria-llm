import { afterEach, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ensureTrust } from "@/core/app/trust";
import { orderPlan } from "@/core/firma/order";
import { startWorkerWith, workerCommand } from "@/core/firma/process";
import type { WorkerEvent, WorkOrder } from "@/core/firma/protocol";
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
test("das fertige Programm ruft sich selbst auf, sonst startet Bun die Quelle", () => {
  expect(workerCommand("a.json", "C:/dist/ProletariaLLM.exe")).toEqual(["C:/dist/ProletariaLLM.exe", "--firma-auftrag", "a.json"]);
  const command = workerCommand("a.json", "C:/bun/bun.exe");
  expect(command.slice(-2)).toEqual(["--firma-auftrag", "a.json"]);
  expect(existsSync(command.at(-3)!)).toBe(true);
});
