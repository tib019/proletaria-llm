import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { JobQueue } from "@/core/firma/queue";
import { Staff } from "@/core/firma/staff";
import { createWorkspace, discardWorkspace, resetWorkspace, workspaceDiff } from "@/core/firma/workspace";
import { tempDir } from "../helpers";
import { git, project } from "./model";

test("Auftrag: Einzelheiten ändern und entfernen überstehen den Neustart", async () => {
  const file = join(await tempDir(), "auftraege.json");
  const queue = new JobQueue(file);
  await queue.load();
  const [a, b] = [await queue.add({ raum: "r", agent: "x", auftrag: "A" }), await queue.add({ raum: "r", agent: "x", auftrag: "B" })];
  expect(a.runde).toBe(1);
  await queue.update(a.id, { status: "gescheitert", runde: 2, bericht: "Test rot", hinweis: "mach neu" });
  await queue.update(a.id, { hinweis: undefined });
  await queue.remove(b.id);
  const again = new JobQueue(file);
  await again.load();
  expect(again.list()).toEqual([{ ...a, status: "gescheitert", runde: 2, bericht: "Test rot" }]);
  await expect(again.remove(b.id)).rejects.toThrow("nicht gefunden");
});
test("Aufträge aus Teil 1 ohne Runde bekommen eine", async () => {
  const file = join(await tempDir(), "auftraege.json");
  await writeFile(file, JSON.stringify([{ id: "alt", raum: "r", agent: "x", auftrag: "A", status: "arbeitet", createdAt: 1 }]));
  const queue = new JobQueue(file);
  await queue.load();
  expect(queue.list()[0]).toMatchObject({ runde: 1, status: "angehalten" });
});
test("Umzug ändert nur den Raum", async () => {
  const staff = new Staff(await tempDir());
  const agent = await staff.hire({ name: "Jette", rolle: "tester", raum: "a", beschreibung: "x" });
  await staff.setNotes(agent.id, "merken");
  await staff.move(agent.id, "b");
  expect(await staff.list()).toEqual([{ ...agent, raum: "b" }]);
  expect(await staff.notes(agent.id)).toBe("merken");
});
test("Zurücksetzen verwirft Offenes, behält Commits und Ignoriertes; der Diff zeigt nur Committetes", async () => {
  const ws = await createWorkspace({ repo: await project("http://127.0.0.1:1/v1"), root: await tempDir(), agent: "aaaaaaaa", job: "bbbbbbbb" });
  await writeFile(join(ws.path, "neu.txt"), "neu\n");
  await git(ws.path, "add", "."); await git(ws.path, "commit", "-m", "Neu");
  await writeFile(join(ws.path, "a.txt"), "halb\n"); await writeFile(join(ws.path, "rest.txt"), "halb\n");
  await mkdir(join(ws.path, "node_modules")); await writeFile(join(ws.path, "node_modules", "x"), "x");
  await resetWorkspace(ws);
  expect((await readFile(join(ws.path, "a.txt"), "utf8")).trim()).toBe("alt");
  expect(["neu.txt", "rest.txt", "node_modules/x"].map((f) => existsSync(join(ws.path, f)))).toEqual([true, false, true]);
  const diff = await workspaceDiff(ws);
  expect(diff).toContain("+neu");
  expect(diff).not.toContain("halb");
  await discardWorkspace(ws);
});
