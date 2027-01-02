import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { integrate } from "@/core/firma/integrate";
import { advance, createWorkspace, startFrom, type Workspace } from "@/core/firma/workspace";
import { runProcess } from "@/runtime/tools/core/util";
import { tempDir } from "../helpers";
import { git, project } from "./model";

/** Ein Projekt, darin der Sammelzweig und der Ordner einer Person. */
async function office() {
  const repo = await project("http://127.0.0.1:1/v1");
  const root = await tempDir("plm-firma-");
  const collector = await createWorkspace({ repo, root, agent: "plan", job: "bbbbbbbb" });
  const person = await createWorkspace({ repo, root, agent: "aaaaaaaa", job: "bbbbbbbb", from: collector.branch });
  const ran: string[] = [];
  const red = new Set<string>();
  const run = async (command: string, cwd: string) => { ran.push(command); expect(cwd).toBe(person.path); return { ok: !red.has(command), output: `Ausgabe von ${command}` }; };
  const join_ = () => integrate({ workspace: person.path, sammelzweig: collector.branch, checks: ["eins", "zwei"], run });
  return { repo, root, collector, person, ran, red, run, integrate: join_ };
}
async function commit(ws: Workspace, file: string, text: string) {
  await writeFile(join(ws.path, file), text);
  await git(ws.path, "add", ".");
  await git(ws.path, "commit", "-m", `${file}: ${text.trim()}`);
}
const head = (ws: Workspace) => git(ws.path, "rev-parse", "HEAD");
const content = async (ws: Workspace, file: string) => (await readFile(join(ws.path, file), "utf8")).trim();
const open = async (ws: Workspace) => (await runProcess("git", ["-C", ws.path, "rev-parse", "-q", "--verify", "MERGE_HEAD"])).code === 0;
const gitFile = async (ws: Workspace, name: string) => resolve(ws.path, await git(ws.path, "rev-parse", "--git-path", name));

test("mit from beginnt der Branch dort, und das Ziel ist from", async () => {
  const { repo, root, collector } = await office();
  await commit(collector, "sammel.txt", "eins\n");
  const ws = await createWorkspace({ repo, root, agent: "cccccccc", job: "bbbbbbbb", from: collector.branch });
  expect(ws.target).toBe(collector.branch);
  expect(await head(ws)).toBe(await head(collector));
}, 60_000);
test("unveränderter Sammelzweig: nichts läuft noch einmal", async () => {
  const o = await office();
  await commit(o.person, "meins.txt", "meins\n");
  const before = await head(o.person);
  expect(await o.integrate()).toEqual({ ok: true });
  expect(o.ran).toEqual([]);
  expect(await head(o.person)).toBe(before);
}, 60_000);
test("ein fremder Commit in anderer Datei kommt dazu, jeder Prüfbefehl läuft einmal", async () => {
  const o = await office();
  await commit(o.person, "meins.txt", "meins\n");
  await commit(o.collector, "fremd.txt", "fremd\n");
  expect(await o.integrate()).toEqual({ ok: true });
  expect(await content(o.person, "meins.txt")).toBe("meins");
  expect(await content(o.person, "fremd.txt")).toBe("fremd");
  expect(o.ran).toEqual(["eins", "zwei"]);
  // Schon enthalten: nicht noch einmal prüfen
  expect(await o.integrate()).toEqual({ ok: true });
  expect(o.ran).toEqual(["eins", "zwei"]);
}, 60_000);
test("beide ändern a.txt: Konflikt mit Dateiname, kein offener Merge", async () => {
  const o = await office();
  await commit(o.person, "a.txt", "meins\n");
  await commit(o.collector, "a.txt", "fremd\n");
  const before = await head(o.person);
  const result = await o.integrate();
  expect(result).toMatchObject({ ok: false, grund: "konflikt" });
  expect(result.ok === false && result.text).toContain("a.txt");
  expect(await open(o.person)).toBe(false);
  expect(await head(o.person)).toBe(before);
  expect(await git(o.person.path, "status", "--porcelain")).toBe("");
  expect(o.ran).toEqual([]);
}, 60_000);
test("roter Prüfbefehl: Befehl und Ausgabe, der Branch steht wieder wie davor", async () => {
  const o = await office();
  await commit(o.person, "meins.txt", "meins\n");
  await commit(o.collector, "fremd.txt", "fremd\n");
  const before = await head(o.person);
  o.red.add("zwei");
  const result = await o.integrate();
  expect(result).toMatchObject({ ok: false, grund: "rot" });
  expect(result.ok === false && result.text).toContain("zwei");
  expect(result.ok === false && result.text).toContain("Ausgabe von zwei");
  expect(await head(o.person)).toBe(before);
  expect(existsSync(join(o.person.path, "fremd.txt"))).toBe(false);
}, 60_000);
test("mitten im Prüfen beendet: Der ungeprüfte Merge zählt nicht, beim nächsten Mal läuft alles noch einmal", async () => {
  const o = await office();
  await commit(o.person, "meins.txt", "meins\n");
  await commit(o.collector, "fremd.txt", "fremd\n");
  let reached = false;
  // Kommt nie zurück, wie ein beendeter Prozess
  void integrate({ workspace: o.person.path, sammelzweig: o.collector.branch, checks: ["eins"], run: () => { reached = true; return new Promise(() => undefined); } });
  for (let i = 0; i < 400 && !reached; i += 1) await Bun.sleep(25);
  expect(reached).toBe(true);
  expect(await o.integrate()).toEqual({ ok: true });
  expect(o.ran).toEqual(["eins", "zwei"]);
}, 60_000);
test("advance rückt vor; ist der Sammelzweig weiter, gibt es false und nichts ändert sich", async () => {
  const o = await office();
  await commit(o.person, "meins.txt", "meins\n");
  expect(await advance(o.collector, o.person.branch)).toBe(true);
  expect(await head(o.collector)).toBe(await head(o.person));
  expect(await content(o.collector, "meins.txt")).toBe("meins");
  await commit(o.person, "mehr.txt", "mehr\n");
  await commit(o.collector, "fremd.txt", "fremd\n");
  const before = await head(o.collector);
  expect(await advance(o.collector, o.person.branch)).toBe(false);
  expect(await head(o.collector)).toBe(before);
  expect(await open(o.collector)).toBe(false);
  expect(await git(o.collector.path, "status", "--porcelain")).toBe("");
}, 60_000);
test("startFrom verwirft Offenes, angefangene Merges und den Merkzettel, node_modules bleibt", async () => {
  const o = await office();
  await commit(o.person, "a.txt", "meins\n");
  await commit(o.collector, "a.txt", "fremd\n");
  await runProcess("git", ["-C", o.person.path, "merge", o.collector.branch]);
  expect(await open(o.person)).toBe(true);
  await writeFile(join(o.person.path, "neu.txt"), "neu\n");
  await mkdir(join(o.person.path, "node_modules"));
  await writeFile(join(o.person.path, "node_modules", "x"), "x");
  const marker = await gitFile(o.person, "proletaria-plan.json");
  await writeFile(marker, "{}");
  await startFrom(o.person, o.collector.branch);
  expect(await head(o.person)).toBe(await head(o.collector));
  expect(await git(o.person.path, "symbolic-ref", "--short", "HEAD")).toBe(o.person.branch);
  expect(await open(o.person)).toBe(false);
  expect(await git(o.person.path, "status", "--porcelain")).toBe("");
  expect(existsSync(join(o.person.path, "neu.txt"))).toBe(false);
  expect(existsSync(join(o.person.path, "node_modules", "x"))).toBe(true);
  expect(existsSync(marker)).toBe(false);
}, 60_000);

test("ändert der Merge eine Lockdatei, wird vor den Prüfungen eingerichtet", async () => {
  const o = await office();
  await commit(o.person, "meins.txt", "meins\n");
  await commit(o.collector, "bun.lock", "neu\n");
  const order: string[] = [];
  const result = await integrate({
    workspace: o.person.path, sammelzweig: o.collector.branch, checks: ["eins"], run: async (command) => { order.push(command); return { ok: true, output: "" }; },
    setUp: async () => { order.push("einrichten"); await writeFile(join(o.person.path, "bun.lock"), "umgeschrieben\n"); await writeFile(join(o.person.path, "rest.txt"), "x\n"); return { ok: true, output: "" }; }
  });
  expect(result).toEqual({ ok: true });
  expect(order).toEqual(["einrichten", "eins"]);
  expect(await content(o.person, "bun.lock")).toBe("neu");
  expect(existsSync(join(o.person.path, "rest.txt"))).toBe(false);
  expect(await content(o.person, "meins.txt")).toBe("meins");
}, 60_000);
test("scheitert das Einrichten nach dem Merge, zählt das wie rot; ohne Lockdatei läuft es nicht", async () => {
  const o = await office();
  await commit(o.person, "meins.txt", "meins\n");
  await commit(o.collector, "fremd.txt", "x\n");
  let calls = 0;
  const join2 = () => integrate({ workspace: o.person.path, sammelzweig: o.collector.branch, checks: [], run: o.run, setUp: async () => { calls += 1; return { ok: false, output: "kein Netz" }; } });
  expect(await join2()).toEqual({ ok: true });
  expect(calls).toBe(0);
  await commit(o.collector, "bun.lock", "neu\n");
  const before = await head(o.person);
  expect(await join2()).toMatchObject({ ok: false, grund: "rot", text: expect.stringContaining("kein Netz") });
  expect(await head(o.person)).toBe(before);
}, 60_000);
test("auch eine Lockdatei im Unterordner richtet nach dem Merge ein", async () => {
  const o = await office();
  await commit(o.person, "meins.txt", "meins\n");
  await mkdir(join(o.collector.path, "app"));
  await commit(o.collector, "app/bun.lock", "neu\n");
  let calls = 0;
  expect(await integrate({ workspace: o.person.path, sammelzweig: o.collector.branch, checks: [], run: o.run, setUp: async () => { calls += 1; return { ok: true, output: "" }; } })).toEqual({ ok: true });
  expect(calls).toBe(1);
}, 60_000);
