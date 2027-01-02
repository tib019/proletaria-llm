import { expect, test } from "bun:test";
import { Firma } from "@/core/firma/firma";
import { OPEN_PROJECT } from "@/core/firma/plan";
import { git } from "./model";
import { answer, office } from "./office";

test("Einrichten: erst Vorschau, dann Leute; unbekannte Projekte wählt der Nutzer", async () => {
  const { firma, folders, state } = await office();
  expect((await firma.view()).agenten).toHaveLength(1);
  state.reply = answer({ id: "eins", projekt: "P1" }, { id: "zwei", projekt: "?" });
  await firma.propose("Noch ein Raum");
  const { vorschlag, firma: before } = await firma.view();
  expect(vorschlag!.diff.added).toEqual(["zwei"]);
  expect(before!.raeume).toHaveLength(1);
  await expect(firma.adopt({}, {})).rejects.toThrow();
  await expect(firma.adopt({ zwei: "C:/erfunden" }, {})).rejects.toThrow();
  await expect(firma.adopt({ zwei: OPEN_PROJECT }, {})).rejects.toThrow();
  await firma.adopt({ zwei: folders[1] }, {});
  const after = await firma.view();
  expect(after.firma!.raeume[1].projekt).toBe(folders[1]);
  expect(after.agenten.map((agent) => agent.raum).sort()).toEqual(["eins", "zwei"]);
  expect(after.vorschlag).toBeNull();
});
test("ein Doppelklick auf Übernehmen stellt nur einmal ein", async () => {
  const { firma, state } = await office();
  state.reply = answer({ id: "eins", projekt: "P1" }, { id: "zwei", projekt: "P2" });
  await firma.propose("Noch ein Raum");
  const results = await Promise.allSettled([firma.adopt({}, {}), firma.adopt({}, {})]);
  expect(results.map((r) => r.status)).toEqual(["fulfilled", "rejected"]);
  expect((await firma.view()).agenten).toHaveLength(2);
});
test("ein Doppelklick auf Einstellen ergibt eine Person", async () => {
  const { firma } = await office();
  const person = { name: "Jonna", rolle: "tester", raum: "eins", beschreibung: "Du prüfst." };
  const results = await Promise.allSettled([firma.hire(person), firma.hire(person)]);
  expect(results.map((r) => r.status)).toEqual(["fulfilled", "rejected"]);
  expect((await firma.view()).agenten.filter((agent) => agent.name === "Jonna")).toHaveLength(1);
});
test("fällt ein Raum mit Leuten weg, muss der Nutzer sagen, wohin", async () => {
  const { firma, state } = await office([{ id: "eins", projekt: "P1" }, { id: "zwei", projekt: "P2" }]);
  state.reply = answer({ id: "eins", projekt: "P1" });
  await firma.propose("Zwei weg");
  expect((await firma.view()).vorschlag!.besetzt).toEqual(["zwei"]);
  await expect(firma.adopt({}, {})).rejects.toThrow("Wohin");
  await expect(firma.adopt({}, { zwei: "zwei" })).rejects.toThrow("Wohin");
  await firma.adopt({}, { zwei: "eins" });
  expect((await firma.view()).agenten.map((agent) => agent.raum)).toEqual(["eins", "eins"]);
});
test("ein Raum mit offener Arbeit lässt sich nicht abreißen und nicht auf ein anderes Projekt umhängen", async () => {
  const { firma, state, run, wait } = await office([{ id: "eins", projekt: "P1" }, { id: "zwei", projekt: "P2" }]);
  const job = await firma.assign("zwei", "Bau was");
  (await run(1)).end("done");
  await wait(job.id, "zur_abnahme");
  for (const rooms of [[{ id: "eins", projekt: "P1" }], [{ id: "eins", projekt: "P1" }, { id: "zwei", projekt: "P1" }]]) {
    state.reply = answer(...rooms);
    await firma.propose("Umbau");
    await expect(firma.adopt({}, { zwei: "entlassen" })).rejects.toThrow("noch Arbeit offen");
  }
  expect((await firma.view()).firma!.raeume).toHaveLength(2);
});
test("wer keinen Ordner freigibt, kann dort keinen Auftrag geben", async () => {
  const { firma } = await office(undefined, { trusted: async () => false });
  await expect(firma.assign("eins", "A")).rejects.toThrow("nicht vertraut");
  expect((await firma.view()).auftraege).toEqual([]);
});
test("Feuern: nicht mitten in der Arbeit; offene Arbeit wird übergeben oder verworfen", async () => {
  const { firma, folders, run, wait } = await office([{ id: "eins", projekt: "P1", stellen: [{ rolle: "entwickler", anzahl: 2 }] }, { id: "zwei", projekt: "P2" }]);
  const { agenten } = await firma.view();
  const [a, b] = agenten.filter((agent) => agent.raum === "eins");
  const other = agenten.find((agent) => agent.raum === "zwei")!;
  const job = await firma.assign(a.id, "A");
  const first = await run(1);
  await expect(firma.fire(a.id)).rejects.toThrow("arbeitet gerade");
  first.end("done");
  await wait(job.id, "zur_abnahme");
  await expect(firma.fire(a.id, other.id)).rejects.toThrow("demselben Raum");
  await firma.fire(a.id, b.id);
  expect((await wait(job.id, "zur_abnahme")).agent).toBe(b.id);
  await firma.fire(b.id);
  const after = await firma.view();
  expect(after.auftraege).toEqual([]);
  expect(after.agenten.map((agent) => agent.id)).toEqual([other.id]);
  expect(await git(folders[0], "branch", "--list", "firma/*")).toBe("");
});
test("Neustart: nichts läuft von selbst weiter, wartende Aufträge warten auf das Ja", async () => {
  const { firma, run, deps } = await office();
  const [a] = [await firma.assign("eins", "A"), await firma.assign("eins", "B")];
  await run(1);
  const started: string[] = [];
  const again = new Firma({ ...deps, start: (file) => { started.push(file); return { done: new Promise(() => undefined), stop: () => undefined }; } });
  await again.load();
  again.kick();
  await Bun.sleep(100);
  expect(started).toEqual([]);
  const view = await again.view();
  expect(view.pausiert).toBe(true);
  expect(view.auftraege.map((job) => job.status)).toEqual(["angehalten", "wartet"]);
  expect(view.auftraege[0].id).toBe(a.id);
  await firma.close();
});
test("Einstellen: Vorschlag, dann Ja", async () => {
  const { firma, state } = await office();
  state.reply = JSON.stringify({ name: "Jonna", rolle: "tester", raum: "eins", beschreibung: "Du prüfst." });
  await firma.search("jemand für Tests");
  const { bewerbung, agenten } = await firma.view();
  expect(agenten).toHaveLength(1);
  await firma.hire(bewerbung!);
  expect((await firma.view()).agenten.map((agent) => agent.name)).toContain("Jonna");
  await expect(firma.hire({ ...bewerbung!, raum: "keller" })).rejects.toThrow("gibt es nicht");
});
test("zwei Plätze: nach der Pause starten beide, der dritte wartet auf einen freien", async () => {
  const { firma, runs, run, wait } = await office([{ id: "eins", projekt: "P1", stellen: [{ rolle: "entwickler", anzahl: 3 }] }], { slots: 2 });
  expect((await firma.view()).plaetze).toBe(2);
  firma.pause(true);
  const people = (await firma.view()).agenten;
  for (const person of people) await firma.assign(person.id, `Auftrag für ${person.name}`);
  firma.pause(false);
  const first = await run(2);
  await Bun.sleep(100);
  expect(runs).toHaveLength(2);
  expect(new Set(runs.map((r) => r.order.workspace)).size).toBe(2);
  const waiting = (await firma.view()).auftraege.find((job) => job.status === "wartet")!;
  first.end("done");
  await run(3);
  await wait(waiting.id, "arbeitet");
  await firma.close();
});
