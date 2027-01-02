import { expect, test } from "bun:test";
import { mkdir, readdir, readFile, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { lockFile, withLock } from "@/core/firma/lock";
import { tempDir } from "../helpers";
import { office } from "./office";

const folder = async () => join(await tempDir("plm-sperre-"), "sperren", "projekt");
const deadPid = async () => { const child = Bun.spawn([process.execPath, "--version"], { stdout: "ignore" }); await child.exited; return child.pid; };
/** Eine Sperre, wie sie ein anderer hinterlassen hat */
async function leftBehind(file: string, text: string, age = 0) {
  await mkdir(join(file, ".."), { recursive: true });
  await writeFile(`${file}.1`, text);
  const then = new Date(Date.now() - age);
  await utimes(`${file}.1`, then, then);
}
/** Startet viele auf einmal und merkt sich, wie viele höchstens zugleich drin waren */
async function crowd(file: string, count: number) {
  let inside = 0, most = 0, ran = 0;
  await Promise.all(Array.from({ length: count }, () => withLock(file, async () => {
    most = Math.max(most, ++inside);
    await Bun.sleep(20);
    inside -= 1; ran += 1;
  })));
  return { most, ran };
}

test("gleiche Projekte ergeben dieselbe Sperrdatei im Datenordner der Firma", () => {
  const root = join("daten", "firma");
  expect(lockFile(root, join("x", "app"))).toBe(lockFile(root, join("x", "app", ".")));
  expect(lockFile(root, "a")).not.toBe(lockFile(root, "b"));
  expect(lockFile(root, "a").startsWith(root)).toBe(true);
});
test("zwei Aktionen überschneiden sich nie, und es bleibt nur eine Datei", async () => {
  const file = await folder();
  expect(await crowd(file, 4)).toEqual({ most: 1, ran: 4 });
  expect(await readdir(join(file, ".."))).toHaveLength(1);
}, 30_000);
test("das Ergebnis kommt an, und nach einem Fehler ist die Sperre frei", async () => {
  const file = await folder();
  await expect(withLock(file, async () => { throw new Error("kaputt"); })).rejects.toThrow("kaputt");
  expect(await withLock(file, async () => 7)).toBe(7);
});
test("die Datei enthält die Prozessnummer", async () => {
  const file = await folder();
  await withLock(file, async () => { expect(await readFile(`${file}.1`, "utf8")).toBe(String(process.pid)); });
});
test("eine verwaiste Sperre übernimmt von mehreren Wartenden immer nur einer", async () => {
  const file = await folder();
  await leftBehind(file, String(await deadPid()));
  expect(await crowd(file, 6)).toEqual({ most: 1, ran: 6 });
}, 30_000);
test("eine leere oder unlesbare Sperrdatei blockiert nicht ewig, eine frische leere schon kurz", async () => {
  for (const text of ["", "Unsinn"]) {
    const file = await folder();
    await leftBehind(file, text, 60_000);
    expect(await withLock(file, async () => true, AbortSignal.timeout(1000))).toBe(true);
  }
  const file = await folder();
  await leftBehind(file, "");
  await expect(withLock(file, async () => true, AbortSignal.timeout(500))).rejects.toThrow("angehalten");
  expect(await withLock(file, async () => true, AbortSignal.timeout(10_000))).toBe(true);
}, 30_000);
test("eine uralte Sperre fällt, auch wenn ihre Prozessnummer wieder vergeben ist", async () => {
  const file = await folder();
  await leftBehind(file, String(process.pid), 12 * 60_000);
  expect(await withLock(file, async () => "dran", AbortSignal.timeout(2000))).toBe("dran");
});
test("ein Abbruch beendet das Warten sofort, die Aktion läuft nicht", async () => {
  const file = await folder();
  const stop = new AbortController();
  let ran = false;
  await withLock(file, async () => {
    const waiting = withLock(file, async () => { ran = true; }, stop.signal);
    await Bun.sleep(50);
    const since = Date.now();
    stop.abort();
    await expect(waiting).rejects.toThrow("angehalten");
    expect(Date.now() - since).toBeLessThan(200);
  });
  await expect(withLock(file, async () => { ran = true; }, stop.signal)).rejects.toThrow("angehalten");
  expect(ran).toBe(false);
});

const LOCK = JSON.stringify(join(import.meta.dir, "..", "..", "src", "core", "firma", "lock.ts"));
async function processes(count: number, body: string) {
  const dir = await tempDir("plm-prozess-");
  const script = join(dir, "kind.ts");
  await writeFile(script, `import { appendFile } from "node:fs/promises";\nimport { withLock } from ${LOCK};\nconst [file, log, name] = process.argv.slice(2);\n${body}\n`);
  const log = join(dir, "log.txt");
  const file = join(dir, "sperren", "projekt");
  const spawn = () => Array.from({ length: count }, (_, i) => Bun.spawn([process.execPath, script, file, log, `p${i}`], { stdout: "pipe", stderr: "inherit" }));
  const lines = async () => (await readFile(log, "utf8")).trim().split("\n");
  return { file, spawn, lines };
}

test("die Sperre gilt zwischen echten Prozessen", async () => {
  const p = await processes(2, "for (let i = 0; i < 4; i += 1) { await withLock(file, async () => { await appendFile(log, `${name} an\\n`); await Bun.sleep(40); await appendFile(log, `${name} aus\\n`); }); await Bun.sleep(5); }");
  await leftBehind(p.file, String(await deadPid()));
  expect(await Promise.all(p.spawn().map((child) => child.exited))).toEqual([0, 0]);
  const lines = await p.lines();
  expect(lines).toHaveLength(16);
  for (let i = 0; i < lines.length; i += 2) expect(lines[i + 1]).toBe(lines[i].replace(" an", " aus"));
}, 60_000);
test("wird der Prozess mit der Sperre beendet, übernimmt der nächste", async () => {
  const p = await processes(1, 'await withLock(file, async () => { process.stdout.write("drin"); await Bun.sleep(60_000); });');
  const [child] = p.spawn();
  await child.stdout.getReader().read();
  await expect(withLock(p.file, async () => true, AbortSignal.timeout(700))).rejects.toThrow("angehalten");
  child.kill();
  await child.exited;
  expect(await withLock(p.file, async () => true, AbortSignal.timeout(10_000))).toBe(true);
}, 60_000);
test("nur mit „einzeln“ bekommt der Arbeitsprozess eine Sperre", async () => {
  const { firma, root, run, wait } = await office();
  const projekt = (await firma.view()).firma!.raeume[0].projekt!;
  await firma.setUpProject(projekt, { einrichten: "", pruefen: [], einzeln: true });
  const first = await firma.assign("eins", "Eins");
  const one = await run(1);
  expect(one.order.sperre).toBe(lockFile(root, projekt));
  one.end("failed");
  await wait(first.id, "gescheitert");
  await firma.setUpProject(projekt, { einrichten: "", pruefen: [], einzeln: false });
  await firma.assign("eins", "Zwei");
  const two = await run(2);
  expect(two.order.sperre).toBeUndefined();
  two.end("done");
  await firma.close();
}, 60_000);
