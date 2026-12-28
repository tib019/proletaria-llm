import { expect, test } from "bun:test";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { JobQueue } from "@/core/firma/queue";
import { tempDir } from "../helpers";

const job = (agent: string, auftrag = "Tu was") => ({ raum: "stuur", agent, auftrag });
const open = async (slots = 1) => { const file = join(await tempDir(), "firma", "auftraege.json"); const queue = new JobQueue(file, slots); await queue.load(); return { queue, file }; };

test("ein Platz: der zweite wartet, bis der erste zur Abnahme geht", async () => {
  const { queue } = await open();
  const a = await queue.add(job("a")); const b = await queue.add(job("b"));
  expect((await queue.next())?.id).toBe(a.id);
  expect(await queue.next()).toBeUndefined();
  await queue.setStatus(a.id, "prueft");
  expect(await queue.next()).toBeUndefined();
  await queue.setStatus(a.id, "zur_abnahme");
  expect((await queue.next())?.id).toBe(b.id);
});
test("zwei Plätze: nie zwei Aufträge für denselben Agenten", async () => {
  const { queue } = await open(2);
  await queue.add(job("a")); await queue.add(job("a")); const c = await queue.add(job("c"));
  await queue.next();
  expect((await queue.next())?.id).toBe(c.id);
  expect(await queue.next()).toBeUndefined();
});
test("gleichzeitige Abfragen vergeben einen Platz nur einmal", async () => {
  const { queue } = await open();
  await queue.add(job("a")); await queue.add(job("b"));
  expect((await Promise.all([queue.next(), queue.next()])).filter(Boolean)).toHaveLength(1);
});
test("Neustart: Laufendes ist angehalten, Wartendes bleibt", async () => {
  const { queue, file } = await open();
  await queue.add(job("a")); await queue.add(job("b")); await queue.next();
  const again = new JobQueue(file); await again.load();
  expect(again.list().map((j) => j.status)).toEqual(["angehalten", "wartet"]);
});
test("vorziehen", async () => {
  const { queue } = await open();
  const a = await queue.add(job("a")); const b = await queue.add(job("b"));
  await queue.moveToFront(b.id);
  expect((await queue.next())?.id).toBe(b.id);
  await expect(queue.moveToFront(b.id)).rejects.toThrow("Nur wartende");
  await expect(queue.setStatus("fehlt", "fertig")).rejects.toThrow("nicht gefunden");
  expect(queue.list().map((j) => j.id)).toEqual([b.id, a.id]);
});
test("Schreibfehler: nichts bleibt halb geändert", async () => {
  const { queue, file } = await open();
  const a = await queue.add(job("a"));
  await rm(dirname(file), { recursive: true }); await writeFile(dirname(file), "im Weg");
  await expect(queue.next()).rejects.toThrow();
  await expect(queue.add(job("b"))).rejects.toThrow();
  const both = await Promise.allSettled([queue.setStatus(a.id, "prueft"), queue.setStatus(a.id, "fertig"), queue.moveToFront(a.id)]);
  expect(both.map((r) => r.status)).toEqual(["rejected", "rejected", "rejected"]);
  expect(queue.list()).toEqual([a]);
  await rm(dirname(file));
  expect((await queue.next())?.id).toBe(a.id);
});
test("Laufendes lässt sich weder anhalten noch umbesetzen", async () => {
  const { queue } = await open();
  const a = await queue.add(job("a")); const b = await queue.add(job("b"));
  await queue.next();
  await expect(queue.hold(a.id)).rejects.toThrow("Halte den Auftrag");
  await expect(queue.reassign(a.id, "c")).rejects.toThrow("Halte den Auftrag");
  await queue.reassign(b.id, "c");
  await queue.hold(b.id);
  expect(queue.list()[1]).toMatchObject({ agent: "c", status: "angehalten" });
});
test("kaputte Datei nennt ihren Pfad", async () => {
  for (const text of ["", "{}"]) {
    const file = join(await tempDir(), "firma", "auftraege.json"); await mkdir(dirname(file)); await writeFile(file, text);
    await expect(new JobQueue(file).load()).rejects.toThrow("auftraege.json");
  }
});
