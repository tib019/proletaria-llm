import { expect, test } from "bun:test";
import { join } from "node:path";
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
