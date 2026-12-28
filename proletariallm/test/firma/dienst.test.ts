import { expect, test } from "bun:test";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tempDir } from "../helpers";
import { git } from "./model";
import { answer, office } from "./office";

/** Zwei fertige Aufträge im selben Projekt, jeder hat eine Datei committet */
async function twoDone(files: [string, string], content: [string | Buffer, string | Buffer] = ["eins\n", "zwei\n"]) {
  const all = await office([{ id: "eins", projekt: "P1", stellen: [{ rolle: "entwickler", anzahl: 2 }] }]);
  const ids: string[] = [];
  for (const [i, agent] of (await all.firma.view()).agenten.entries()) {
    const job = await all.firma.assign(agent.id, `Auftrag ${i}`);
    const run = await all.run(i + 1);
    await writeFile(join(run.order.workspace, files[i]), content[i]);
    await git(run.order.workspace, "add", ".");
    await git(run.order.workspace, "commit", "-m", "Arbeit");
    run.end("done");
    await all.wait(job.id, "zur_abnahme");
    ids.push(job.id);
  }
  return { ...all, ids };
}

test("zwei Abnahmen im selben Repo laufen nacheinander", async () => {
  const { firma, folders, ids } = await twoDone(["x.txt", "y.txt"]);
  const results = await Promise.allSettled(ids.map((id) => firma.accept(id)));
  expect(results.map((r) => r.status)).toEqual(["fulfilled", "fulfilled"]);
  expect(await git(folders[0], "status", "--porcelain")).toBe("");
  expect((await git(folders[0], "ls-files")).split("\n")).toEqual(expect.arrayContaining(["x.txt", "y.txt"]));
});
test("die gesicherte Datei beim Konflikt enthält auch Binärdateien, der Hinweis nicht", async () => {
  const mine = Buffer.from([0, 2, 3, 250]);
  const { firma, root, folders, ids, run } = await twoDone(["bild.bin", "bild.bin"], [Buffer.from([0, 1]), mine]);
  const base = await git(folders[0], "rev-parse", "HEAD");
  await firma.accept(ids[0]);
  await firma.accept(ids[1]);
  const copy = join(await tempDir("plm-patch-"), "stand");
  await git(folders[0], "worktree", "add", "--detach", copy, base);
  await git(copy, "apply", join(root, "auftraege", ids[1], "runde-1.diff"));
  expect(await readFile(join(copy, "bild.bin"))).toEqual(mine);
  expect((await run(3)).plan).not.toContain("GIT binary patch");
});
test("ein Anhalten während des Abschlusses trifft nicht die nächste Runde", async () => {
  const { firma, run, wait } = await office();
  const staff = (firma as unknown as { staff: { record(...args: unknown[]): Promise<void> } }).staff;
  const record = staff.record.bind(staff);
  let id = "";
  staff.record = async (...args) => { staff.record = record; firma.stop(id); return record(...args); };
  id = (await firma.assign("eins", "A")).id;
  const first = await run(1);
  first.emit({ type: "plan", event: { type: "phase", task: "A1", phase: "umsetzen", attempt: 0, at: 1 } });
  first.end("done");
  await wait(id, "zur_abnahme");
  await firma.sendBack(id, "anders");
  (await run(2)).end("done");
  await wait(id, "zur_abnahme");
});
test("Zurückgeben ohne Text behält den Hinweis, neuer Text ersetzt ihn", async () => {
  const { firma, run, wait } = await office();
  const job = await firma.assign("eins", "A");
  (await run(1)).end("done");
  await wait(job.id, "zur_abnahme");
  await firma.sendBack(job.id, "Ohne neue Pakete");
  (await run(2)).end("failed", "Test rot");
  await wait(job.id, "gescheitert");
  await firma.sendBack(job.id, "");
  const third = await run(3);
  expect(third.plan).toContain("Ohne neue Pakete");
  expect(third.plan).toContain("Test rot");
  third.end("failed", "Typfehler");
  await wait(job.id, "gescheitert");
  await firma.sendBack(job.id, "");
  const fourth = await run(4);
  expect(fourth.plan).toContain("Ohne neue Pakete");
  expect(fourth.plan).toContain("Typfehler");
  expect(fourth.plan).not.toContain("Test rot");
  fourth.end("stopped");
  await wait(job.id, "angehalten");
  await firma.sendBack(job.id, "Doch mit Paket");
  const fifth = await run(5);
  expect(fifth.plan).toContain("Doch mit Paket");
  expect(fifth.plan).not.toContain("Ohne neue Pakete");
  fifth.end("done");
});
test("ein vergebener oder leerer Name wird nicht eingestellt", async () => {
  const { firma } = await office();
  const person = { name: "Jonna", rolle: "tester", raum: "eins", beschreibung: "Du prüfst." };
  await firma.hire(person);
  await expect(firma.hire({ ...person, name: " jONNA " })).rejects.toThrow("schon jemand");
  await expect(firma.hire({ ...person, name: "  " })).rejects.toThrow("Name");
  expect((await firma.view()).agenten).toHaveLength(2);
});
test("nach einer Personaländerung stimmt der offene Vorschlag wieder", async () => {
  const { firma, state } = await office([{ id: "eins", projekt: "P1" }, { id: "zwei", projekt: "P2", stellen: [] }]);
  state.reply = answer({ id: "eins", projekt: "P1" });
  await firma.propose("Zwei weg");
  await firma.hire({ name: "Jonna", rolle: "tester", raum: "zwei", beschreibung: "" });
  expect((await firma.view()).vorschlag!.besetzt).toEqual(["zwei"]);
  await firma.fire((await firma.view()).agenten.find((a) => a.name === "Jonna")!.id);
  expect((await firma.view()).vorschlag!.besetzt).toEqual([]);
});
test("wer während der Vertrauensfrage gefeuert wird, bekommt keinen Auftrag", async () => {
  let release: (yes: boolean) => void = () => undefined;
  let hold = false;
  const { firma } = await office(undefined, { trusted: () => (hold ? new Promise<boolean>((done) => { release = done; }) : Promise.resolve(true)) });
  const [agent] = (await firma.view()).agenten;
  hold = true;
  const pending = firma.assign(agent.id, "A").then(() => "angenommen", (error: Error) => error.message);
  await Bun.sleep(50);
  await firma.fire(agent.id);
  release(true);
  expect(await pending).toContain("nicht mehr");
  expect((await firma.view()).auftraege).toEqual([]);
});
test("während am Team geändert wird, kommt kein Auftrag dazwischen", async () => {
  const { firma } = await office();
  const staff = (firma as unknown as { staff: { fire(id: string): Promise<void> } }).staff;
  const fire = staff.fire.bind(staff);
  let go: () => void = () => undefined;
  staff.fire = async (id) => { await new Promise<void>((done) => { go = done; }); await fire(id); };
  const [agent] = (await firma.view()).agenten;
  const firing = firma.fire(agent.id);
  await Bun.sleep(50);
  await expect(firma.assign(agent.id, "A")).rejects.toThrow("Team");
  go();
  await firing;
});
test("umziehen geht nur in einen Arbeitsraum", async () => {
  const { firma, state } = await office([{ id: "eins", projekt: "P1" }, { id: "zwei", projekt: "P2" }]);
  state.reply = answer({ id: "eins", projekt: "P1" }, { id: "zwei", art: "gemeinschaft", stellen: [] });
  await firma.propose("Zwei wird Pause");
  await expect(firma.adopt({}, { zwei: "zwei" })).rejects.toThrow("Wohin");
  await firma.adopt({}, { zwei: "eins" });
});
test("während ein Auftrag anläuft, überlegt das Modell nicht nebenher", async () => {
  const { firma, state, run } = await office();
  state.free = false;
  await firma.assign("eins", "A");
  state.free = true;
  firma.kick();
  const proposed = firma.propose("Umbau").then(() => "vorgeschlagen", (error: Error) => error.message);
  expect(firma.busy).toBe(true);
  expect(await proposed).toContain("arbeitet gerade");
  (await run(1)).end("done");
});
test("scheitert der Umbau unterwegs, gelingt der zweite Versuch", async () => {
  const { firma, state } = await office([{ id: "eins", projekt: "P1" }, { id: "zwei", projekt: "P2" }]);
  const staff = (firma as unknown as { staff: { move(id: string, raum: string): Promise<void> } }).staff;
  const move = staff.move.bind(staff);
  staff.move = async () => { staff.move = move; throw new Error("Platte voll"); };
  state.reply = answer({ id: "eins", projekt: "P1" });
  await firma.propose("Zwei weg");
  await expect(firma.adopt({}, { zwei: "eins" })).rejects.toThrow("Platte voll");
  await firma.adopt({}, { zwei: "eins" });
  const view = await firma.view();
  expect(view.firma!.raeume.map((room) => room.id)).toEqual(["eins"]);
  expect(view.agenten.map((agent) => agent.raum)).toEqual(["eins", "eins"]);
});
