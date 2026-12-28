import { afterEach, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ensureTrust } from "@/core/app/trust";
import { Firma } from "@/core/firma/firma";
import type { FirmPlan } from "@/core/firma/plan";
import { startWorkerWith } from "@/core/firma/process";
import type { WorkerEvent } from "@/core/firma/protocol";
import { createPersistencePaths } from "@/persistence/storage/paths";
import { tempDir } from "../helpers";
import { fakeModel, git, project, willing } from "./model";

const ends: Array<() => unknown> = [];
afterEach(async () => { for (const end of ends.splice(0).reverse()) await end(); });

async function office(answer: Parameters<typeof fakeModel>[0], names: string[], env: Record<string, string>[] = []) {
  const model = fakeModel(answer);
  ends.push(model.stop);
  const home = await tempDir("plm-heim-");
  const folders = await Promise.all(names.map((_, i) => project(model.url, env[i])));
  const plan: FirmPlan = { name: "Test", stil: "hell", raeume: names.map((id, i) => ({ id, name: id, art: "workspace", projekt: folders[i], stellen: [{ rolle: "entwickler", anzahl: 1 }] })) };
  const events: Array<{ job: string; event: WorkerEvent }> = [];
  const firma = new Firma({
    root: join(home, "firma"), home, projects: async () => folders, free: () => true, changed: () => undefined,
    trusted: (folder) => ensureTrust(folder, async () => true, join(home, "trusted.json")),
    ask: async () => JSON.stringify({ ...plan, raeume: plan.raeume.map((room, i) => ({ ...room, projekt: `P${i + 1}` })) }),
    start: startWorkerWith({ ...process.env }), live: (job, _agent, event) => events.push({ job: job.id, event })
  });
  await firma.load();
  await firma.propose("Los");
  await firma.adopt({}, {});
  ends.push(() => firma.close());
  const wait = async (id: string, ...states: string[]) => {
    for (let i = 0; i < 1200; i += 1) {
      const job = (await firma.view()).auftraege.find((j) => j.id === id)!;
      if (states.includes(job.status)) return job;
      await Bun.sleep(50);
    }
    throw new Error(`Auftrag blieb hängen: ${JSON.stringify((await firma.view()).auftraege)}`);
  };
  return { firma, folders, events, model, wait, home };
}

test("Abnahme Stufe 1: zwei Projekte, je ein Auftrag, nacheinander, jeder im richtigen Repo", async () => {
  const { firma, folders, events, wait } = await office(willing, ["eins", "zwei"], [{ PLM_FARBE: "rot" }, { PLM_FARBE: "blau" }]);
  await firma.setUpProject(folders[0], { einrichten: "mkdir node_modules", pruefen: ["bun --version"] });
  const [a, b] = [await firma.assign("eins", "Lege neu.txt an"), await firma.assign("zwei", "Lege neu.txt an")];
  expect((await wait(a.id, "zur_abnahme", "gescheitert")).bericht).toContain("Fertig: A1");
  expect((await wait(b.id, "zur_abnahme", "gescheitert")).status).toBe("zur_abnahme");
  // Nacheinander: Das Ende des ersten kommt vor allem, was der zweite tut
  expect(events.findIndex((e) => e.job === a.id && e.event.type === "ende")).toBeLessThan(events.findIndex((e) => e.job === b.id));
  for (const folder of folders) expect(existsSync(join(folder, "neu.txt"))).toBe(false);
  expect(await firma.diff(a.id)).toContain("+neu");

  await firma.accept(a.id);
  expect(existsSync(join(folders[0], "neu.txt"))).toBe(true);
  expect(existsSync(join(folders[1], "neu.txt"))).toBe(false);
  await firma.accept(b.id);
  expect((await readFile(join(folders[1], "neu.txt"), "utf8")).trim()).toBe("neu");
  expect(await git(folders[1], "branch", "--list", "firma/*")).toBe("");
  const { agenten } = await firma.view();
  expect(agenten.map((agent) => agent.akte.auftraege)).toEqual([1, 1]);
}, 120_000);

test("Umgebungswerte eines Projekts gelten nur in seinem Prozess", async () => {
  const { firma, folders, wait } = await office(willing, ["eins", "zwei"], [{ PLM_FARBE: "rot" }, {}]);
  for (const folder of folders) await firma.setUpProject(folder, { einrichten: `bun -e "console.log('farbe=' + process.env.PLM_FARBE); process.exit(1)"`, pruefen: [] });
  const jobs = [await firma.assign("eins", "x"), await firma.assign("zwei", "x")];
  const [a, b] = [await wait(jobs[0].id, "gescheitert"), await wait(jobs[1].id, "gescheitert")];
  expect(a.bericht).toContain("nicht einrichten");
  expect(a.bericht).toContain("farbe=rot");
  expect(b.bericht).toContain("farbe=undefined");
  expect(process.env.PLM_FARBE).toBeUndefined();
}, 120_000);

test("Anhalten lässt die halbe Arbeit liegen, Fortsetzen macht dort weiter, die Notizen kommen beim nächsten Mal mit", async () => {
  let slow = true;
  const { firma, folders, model, wait } = await office(async (texts) => {
    const reply = willing(texts);
    // Nach dem Schreiben bleibt das Modell hängen, bis angehalten wird
    if (slow && reply === "Fertig.") await Bun.sleep(60_000);
    return reply;
  }, ["eins"]);
  const job = await firma.assign("eins", "Lege neu.txt an");
  for (let i = 0; i < 600 && model.seen.length < 2; i += 1) await Bun.sleep(50);
  firma.stop(job.id);
  const stopped = await wait(job.id, "angehalten");
  expect(existsSync(join(stopped.workspace!.path, "neu.txt"))).toBe(true);
  slow = false;
  await firma.resume(job.id);
  await wait(job.id, "zur_abnahme");
  await firma.accept(job.id);
  expect(existsSync(join(folders[0], "neu.txt"))).toBe(true);

  await writeFile(join(folders[0], "a.txt"), "anders\n");
  await git(folders[0], "commit", "-am", "weiter");
  await firma.assign("eins", "Noch etwas");
  for (let i = 0; i < 600 && !model.seen.some((texts) => texts.join().includes("Noch etwas")); i += 1) await Bun.sleep(50);
  expect(model.seen.find((texts) => texts.join().includes("Noch etwas"))!.join()).toContain("neu.txt liegt im Hauptordner");
}, 120_000);

test("ein Auftrag fasst weder den gespeicherten Stand des Projekts noch Dateien außerhalb des Workspace an", async () => {
  let tried = false;
  const { firma, folders, wait } = await office((texts) => {
    if (!tried && texts.at(-1)!.includes("Setze genau EINE Aufgabe")) { tried = true; return { tool: "write", input: { file_path: join(folders0(), "a.txt"), content: "kaputt" } }; }
    if (texts.at(-1)!.includes("gehört nicht zu")) return { tool: "write", input: { file_path: "neu.txt", content: "neu\n" } };
    return willing(texts);
  }, ["eins"]);
  function folders0() { return folders[0]; }
  const job = await firma.assign("eins", "Lege neu.txt an");
  await wait(job.id, "zur_abnahme");
  expect(await readFile(join(folders[0], "a.txt"), "utf8")).toContain("alt");
  expect(existsSync(createPersistencePaths(folders[0]).appStateFile)).toBe(false);
  expect((await git(folders[0], "status", "--porcelain"))).toBe("");
}, 120_000);
