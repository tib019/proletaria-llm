import { expect, test } from "bun:test";
import { appendFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Staff, summarize, type RecordEntry } from "@/core/firma/staff";
import { tempDir } from "../helpers";

const person = { name: "Jette", rolle: "tester", raum: "stuur", beschreibung: "Schreibt Tests." };
const entry = (ergebnis: RecordEntry["ergebnis"], nachbesserungen = 0): RecordEntry => ({ auftrag: "a", ergebnis, nachbesserungen, dauerMs: 1, einwaende: [], at: 1 });

test("einstellen, Neustart, feuern", async () => {
  const root = await tempDir();
  expect(await new Staff(root).list()).toEqual([]);
  const hired = await new Staff(root).hire(person);
  expect(await new Staff(root).list()).toEqual([hired]);
  await new Staff(root).record(hired.id, entry("bestanden"));
  await new Staff(root).fire(hired.id);
  expect(await new Staff(root).list()).toEqual([]);
  expect(await Bun.file(join(root, "archiv", hired.id, "akte.jsonl")).exists()).toBe(true);
});
test("Notizen haben eine Grenze", async () => {
  const staff = new Staff(await tempDir());
  const { id } = await staff.hire(person);
  expect(await staff.notes(id)).toBe("");
  await staff.setNotes(id, "Tests laufen mit bun.");
  expect(await staff.notes(id)).toBe("Tests laufen mit bun.");
  await expect(staff.setNotes(id, "x".repeat(6001))).rejects.toThrow("zu lang");
});
test("halbe letzte Zeile der Akte stört nicht", async () => {
  const root = await tempDir();
  const staff = new Staff(root);
  const { id } = await staff.hire(person);
  await staff.record(id, entry("bestanden"));
  await appendFile(join(root, "agenten", id, "akte.jsonl"), '{"auftrag":');
  expect(await staff.records(id)).toHaveLength(1);
  await staff.record(id, entry("gescheitert"));
  expect((await staff.records(id)).map((e) => e.ergebnis)).toEqual(["bestanden", "gescheitert"]);
});
test("Kennung kann den Ordner nicht verlassen", async () => {
  const staff = new Staff(await tempDir());
  await expect(staff.fire("../../x")).rejects.toThrow("Ungültige");
});
test("Quote erst ab fünf Aufträgen, Angehaltenes zählt nicht", () => {
  const four = [entry("bestanden", 2), entry("bestanden"), entry("bestanden"), entry("gescheitert", 2)];
  expect(summarize([...four, entry("angehalten")])).toEqual({ auftraege: 4, quote: null, nachbesserungen: 4 });
  expect(summarize([...four, entry("bestanden")]).quote).toBe(0.8);
});
test("kaputter Agent verdeckt die anderen nicht", async () => {
  const root = await tempDir(); const staff = new Staff(root); const hired = await staff.hire(person); await staff.hire({ ...person, name: "Hein" });
  await mkdir(join(root, "agenten", "0123abcd")); await writeFile(join(root, "agenten", "0123abcd", "agent.json"), "{}");
  const names = (await staff.list()).map((a) => a.name);
  expect(names).toEqual(["Hein", hired.name]);
});
