import { expect, test } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { JobQueue, type Job, type JobStatus, type PlanTeil } from "@/core/firma/queue";
import { pickFor, sharedState } from "@/core/firma/share";
import type { Agent } from "@/core/firma/staff";
import { tempDir } from "../helpers";

const person = (id: string, rolle = "entwickler", raum = "stuur"): Agent => ({ id, name: id, rolle, raum, beschreibung: "" });
const job = (id: string, details: Partial<Job> = {}): Job => ({ id, raum: "stuur", agent: "", auftrag: id, status: "wartet", runde: 1, createdAt: 0, ...details });
const sammel = (status: JobStatus = "wartet") => job("s", { geteilt: true, status });
const teil = (aufgabe: string, details: Partial<PlanTeil> = {}): PlanTeil => ({ von: "s", aufgabe, titel: aufgabe, braucht: [], dateien: [`${aufgabe}.txt`], ...details });
const part = (aufgabe: string, details: Partial<PlanTeil> = {}, rest: Partial<Job> = {}) => job(aufgabe, { teil: teil(aufgabe, details), ...rest });

const staff = [person("t", "tester"), person("x", "entwickler", "kombuese"), person("a"), person("b")];
const pick = (target: Job, others: Job[] = [], busy: string[] = []) => pickFor(staff)(target, [sammel(), ...others, target], new Set(busy));

test("gewöhnlicher Auftrag: seine Person, wenn sie frei ist", () => {
  expect(pick(job("j", { agent: "t" }))).toBe("t");
  expect(pick(job("j", { agent: "a" }), [], ["a"])).toBeUndefined();
});
test("der Sammelauftrag bekommt nie eine Person", () => {
  expect(pick(job("g", { geteilt: true, agent: "a" }))).toBeUndefined();
});
test("Teil: nur solange der Sammelauftrag wartet oder arbeitet", () => {
  const target = part("T01");
  const withStatus = (status: JobStatus) => pickFor(staff)(target, [sammel(status), target], new Set());
  expect((["wartet", "arbeitet"] as const).map(withStatus)).toEqual(["a", "a"]);
  expect((["angehalten", "gescheitert", "zur_abnahme", "fertig"] as const).map(withStatus)).toEqual([undefined, undefined, undefined, undefined]);
  expect(pickFor(staff)(target, [target], new Set())).toBeUndefined();
});
test("Teil: Voraussetzungen fertig oder schon committet", () => {
  const target = part("T02", { braucht: ["T01"] });
  expect(pick(target)).toBe("a");
  expect(pick(target, [part("T01", {}, { status: "fertig" })])).toBe("a");
  for (const status of ["wartet", "arbeitet", "gescheitert", "angehalten"] as const) expect(pick(target, [part("T01", {}, { status })])).toBeUndefined();
  // die gleiche Kennung in einem anderen Plan zählt nicht
  expect(pick(target, [job("fremd", { teil: teil("T01", { von: "z" }) })])).toBe("a");
});
test("Teil: Dateien eines aktiven Teils sind gesperrt", () => {
  const with_ = (mine: string[], theirs: string[], status: JobStatus = "arbeitet", von = "s") =>
    pick(part("T02", { dateien: mine }), [part("T01", { dateien: theirs, von }, { status, agent: "b" })], ["b"]);
  expect(with_(["src/a.ts"], ["src"])).toBeUndefined();
  expect(with_(["src"], ["src/a.ts"])).toBeUndefined();
  expect(with_(["src/a.ts"], ["src/ab.ts"])).toBe("a");
  expect(with_(["./Src\\A.ts"], ["src/a.ts/"])).toBeUndefined();
  expect(with_([], ["b.ts"])).toBeUndefined();
  expect(with_(["a.ts"], [])).toBeUndefined();
  for (const all of ["*.ts", "src/*", ".", "./", "-A"]) {
    expect(with_([all], ["b.ts"])).toBeUndefined();
    expect(with_(["b.ts"], [all])).toBeUndefined();
  }
  for (const status of ["prueft", "braucht_dich"] as const) expect(with_(["a.ts"], ["a.ts"], status)).toBeUndefined();
  for (const status of ["wartet", "angehalten", "gescheitert", "fertig"] as const) expect(with_(["a.ts"], ["a.ts"], status)).toBe("a");
  expect(with_(["a.ts"], ["a.ts"], "arbeitet", "z")).toBe("a");
});
test("Teil mit Person: nur sie", () => {
  expect(pick(part("T01", {}, { agent: "b" }))).toBe("b");
  expect(pick(part("T01", {}, { agent: "b" }), [], ["b"])).toBeUndefined();
});
test("Teil ohne Person: die erste freie im Raum, kein Tester", () => {
  expect(pick(part("T01"), [], ["a"])).toBe("b");
  expect(pick(part("T01"), [], ["a", "b"])).toBeUndefined();
});

const state = (...parts: Job[]) => sharedState(parts);
const at = (aufgabe: string, status: JobStatus, braucht: string[] = [], bericht?: string) => part(aufgabe, { braucht }, { status, bericht });

test("Stand: ein aktives Teil heißt arbeitet, die laufenden werden genannt", () => {
  expect(state(at("T01", "fertig"), at("T02", "arbeitet"), at("T03", "prueft"), at("T04", "angehalten")))
    .toEqual({ status: "arbeitet", stand: { erledigt: 1, gesamt: 4, aufgabe: "T02, T03" } });
  expect(state(at("T01", "braucht_dich")).status).toBe("arbeitet");
});
test("Stand: alle fertig heißt zur Abnahme", () => {
  expect(state(at("T01", "fertig"), at("T02", "fertig", ["T01"]))).toStrictEqual({ status: "zur_abnahme", stand: { erledigt: 2, gesamt: 2 } });
});
test("Stand: angehalten geht vor wartet", () => {
  expect(state(at("T01", "angehalten"), at("T02", "wartet"), at("T03", "gescheitert")).status).toBe("angehalten");
});
test("Stand: ein Teil, das beginnen kann, heißt wartet", () => {
  expect(state(at("T01", "gescheitert"), at("T02", "wartet")).status).toBe("wartet");
  // T00 hat kein Teil: schon committet
  expect(state(at("T02", "wartet", ["T00"])).status).toBe("wartet");
});
test("Stand: sonst gescheitert, auch wenn etwas Aussichtsloses noch wartet", () => {
  expect(state(at("T01", "fertig"), at("T02", "gescheitert", ["T01"], "Tests rot."), at("T03", "wartet", ["T02"]), at("T04", "wartet", ["T03"])))
    .toEqual({ status: "gescheitert", stand: { erledigt: 1, gesamt: 4 }, bericht: "T02 ist gescheitert:\nTests rot." });
  expect(state(at("T01", "gescheitert", [], "a"), at("T02", "gescheitert", [], "b")).bericht).toBe("T01 ist gescheitert:\na\n\nT02 ist gescheitert:\nb");
});

const open = async (slots: number) => { const file = join(await tempDir(), "firma", "auftraege.json"); const queue = new JobQueue(file, slots); await queue.load(); return { queue, file }; };
const shared = async (slots: number, status: JobStatus = "wartet") => {
  const { queue } = await open(slots);
  const collector = await queue.add({ raum: "stuur", agent: "", auftrag: "Plan", geteilt: true });
  if (status !== "wartet") await queue.setStatus(collector.id, status);
  for (const aufgabe of ["T01", "T02"]) await queue.add({ raum: "stuur", agent: "", auftrag: aufgabe, id: aufgabe, teil: teil(aufgabe, { von: collector.id }) });
  return queue;
};

test("zwei Personen, zwei Plätze: T01 und T02 gleichzeitig, dann nichts", async () => {
  const queue = await shared(2);
  expect(await queue.next(pickFor(staff))).toMatchObject({ id: "T01", agent: "a", status: "arbeitet" });
  expect(await queue.next(pickFor(staff))).toMatchObject({ id: "T02", agent: "b", status: "arbeitet" });
  expect(await queue.next(pickFor(staff))).toBeUndefined();
  expect(queue.list().map((j) => j.agent)).toEqual(["", "a", "b"]);
});
test("der arbeitende Sammelauftrag belegt keinen Platz", async () => {
  const queue = await shared(1, "arbeitet");
  expect((await queue.next(pickFor(staff)))?.id).toBe("T01");
  expect(await queue.next(pickFor(staff))).toBeUndefined();
});
test("der wartende Sammelauftrag wird auch ohne pick nie vergeben", async () => {
  const { queue } = await open(1);
  await queue.add({ raum: "stuur", agent: "", auftrag: "Plan", geteilt: true });
  expect(await queue.next()).toBeUndefined();
});
test("eine einzige Person: erst T01, danach T02", async () => {
  const queue = await shared(2);
  const alone = pickFor([person("a")]);
  expect((await queue.next(alone))?.id).toBe("T01");
  expect(await queue.next(alone)).toBeUndefined();
  await queue.setStatus("T01", "fertig");
  expect(await queue.next(alone)).toMatchObject({ id: "T02", agent: "a" });
});
test("alte auftraege.json ohne neue Felder wird vergeben wie bisher", async () => {
  const old = [{ id: "1", raum: "stuur", agent: "a", auftrag: "eins", status: "wartet", createdAt: 1 }, { id: "2", raum: "stuur", agent: "a", auftrag: "zwei", status: "wartet", createdAt: 2 }];
  for (const choose of [pickFor(staff), undefined]) {
    const file = join(await tempDir(), "firma", "auftraege.json");
    await mkdir(dirname(file)); await writeFile(file, JSON.stringify(old));
    const queue = new JobQueue(file, 2); await queue.load();
    expect(await queue.next(choose)).toMatchObject({ id: "1", agent: "a", status: "arbeitet" });
    expect(await queue.next(choose)).toBeUndefined();
  }
});

test("eine Person, die es nicht mehr gibt, zählt beim Teil wie keine", () => {
  expect(pick(part("T01", {}, { agent: "weg" }))).toBe("a");
  expect(pick(job("j", { agent: "weg" }))).toBe("weg");
});
test("hängt alles an einem gescheiterten, noch begonnenen Teil, ist der Plan gescheitert", () => {
  const stuck = part("T01", {}, { status: "gescheitert", begonnen: true, agent: "a", bericht: "nicht gesichert" });
  const parts = [stuck, part("T02")];
  expect(sharedState(parts, [person("a")])).toMatchObject({ status: "gescheitert", bericht: expect.stringContaining("nicht gesichert") });
  // Wer anderes frei ist, macht weiter
  expect(sharedState(parts, [person("a"), person("b")]).status).toBe("wartet");
});
