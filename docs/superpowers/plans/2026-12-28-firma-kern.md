# Firma, Teil 1: Kern

**Spec:** `docs/superpowers/specs/2026-12-28-firma-design.md` (zuerst lesen)

**Ziel:** Bauplan, Agenten mit Akte, Warteschlange und getrennte Workspaces als geprüfte Bausteine, dazu die Messung für zwei gleichzeitige Agenten und das Sammeln von Trainingsdaten.

**Aufbau:** T01 bis T05 sind unabhängige Dateien in `proletariallm/src/core/firma/`. Keine kennt die Oberfläche oder das Modell. T06 hängt sich in den vorhandenen Plan-Modus. Teil 2 verbindet sie: Auftrag in eigenem Prozess ausführen, Einrichten per Prompt, Liste in der Oberfläche.

**Technik:** TypeScript, Bun, vorhandene Hilfen, keine neuen Abhängigkeiten.

## Reihenfolge

**T06 zuerst**, in einem eigenen Lauf. Ein laufendes Programm kennt seinen neuen Code noch nicht; erst der nächste Start sammelt die Verläufe von T01 bis T05 mit.

1. `proletaria --plan docs/superpowers/plans/2026-12-28-firma-kern.md --tasks T06`
2. `proletaria --plan docs/superpowers/plans/2026-12-28-firma-kern.md`

## Regeln für jede Aufgabe

- Code wörtlich übernehmen. Er ist gegen `main` (f420400) getestet.
- Zuerst die Testdatei anlegen und `run_checks` starten: Es muss fehlschlagen, weil das Modul fehlt. Dann das Modul anlegen, danach muss alles grün sein.
- Pfade sind relativ zum Wurzelordner des Repos.
- Nur die Dateien der eigenen Aufgabe ändern. Nichts in `~/.proletaria` anfassen, Tests nutzen `tempDir()`.
- Kein Modellaufruf, kein Push.

## Worauf der Prüfer achtet

- Fehlerhafte JSON-Antwort des Modells: Meldung statt Absturz (T01).
- Absturz beim Schreiben der Akte: vorhandene Einträge bleiben lesbar (T02).
- Zwei gleichzeitige Abfragen: ein Platz wird nur einmal vergeben (T03).
- Neustart mitten im Auftrag: steht auf „angehalten“, läuft nicht von selbst weiter (T03).
- Merge-Konflikt oder offene Änderungen: das Projekt bleibt unverändert (T04).
- Zugangsdaten im Verlauf: nichts wird gespeichert, der Plan läuft weiter (T06).

## Prüfung für alle Aufgaben

```bash
bun --cwd=proletariallm run check
```

# T01 – Bauplan prüfen und vergleichen

Das Modell liefert später JSON. Hier wird es geprüft, mit allen Fehlern auf einmal, damit es in einem Zug nachbessern kann.

## Schritt 1: Test

Neue Datei `proletariallm/test/firma/plan.test.ts`:

```ts
import { expect, test } from "bun:test";
import { diffFirmPlan, parseFirmPlan, type FirmPlan } from "@/core/firma/plan";

const valid = () => ({
  name: "Agentur", stil: "backstein",
  raeume: [
    { id: "stuur", name: "Stuur", art: "workspace", projekt: "/p/stuur", stellen: [{ rolle: "entwickler", anzahl: 2 }] },
    { id: "treff", name: "Besprechung", art: "gemeinschaft" }
  ]
});
const errorsOf = (raw: unknown) => parseFirmPlan(raw, ["/p/stuur"]).errors.join("\n");

test("gültiger Bauplan", () => {
  const { plan, errors } = parseFirmPlan(valid(), ["/p/stuur"]);
  expect(errors).toEqual([]);
  expect(plan!.raeume[1]).toEqual({ id: "treff", name: "Besprechung", art: "gemeinschaft", stellen: [] });
});
test("unbekanntes Projekt wird abgelehnt", () => {
  expect(parseFirmPlan(valid(), []).errors).toEqual(["Raum stuur: Projekt nicht bekannt: /p/stuur."]);
});
test("nennt alle Fehler auf einmal", () => {
  const raw = valid();
  raw.stil = "neon"; raw.raeume[1].id = "stuur"; raw.raeume[0].stellen![0].anzahl = 9;
  const errors = errorsOf(raw);
  expect(errors).toContain("stil unbekannt: neon");
  expect(errors).toContain("Raum stuur: id doppelt.");
  expect(errors).toContain("Raum stuur: anzahl muss zwischen 1 und 8 liegen.");
});
test("Unsinn vom Modell wirft nicht", () => {
  for (const raw of [null, "x", [], {}, { raeume: [null, 3] }]) expect(errorsOf(raw)).not.toBe("");
  expect(errorsOf({ ...valid(), raeume: [{ id: "../x", art: "gemeinschaft" }] })).toContain("id darf nur");
});
test("Unterschied zweier Baupläne", () => {
  const old = parseFirmPlan(valid(), ["/p/stuur"]).plan as FirmPlan;
  const next: FirmPlan = { ...old, raeume: [{ ...old.raeume[0], name: "Stuur 2" }, { id: "web", name: "Web", art: "gemeinschaft", stellen: [] }] };
  expect(diffFirmPlan(old, next)).toEqual({ added: ["web"], removed: ["treff"], changed: ["stuur"] });
});
```

## Schritt 2: Modul

Neue Datei `proletariallm/src/core/firma/plan.ts`:

```ts
export const ROOM_KINDS = ["workspace", "gemeinschaft"] as const;
export const STYLES = ["backstein", "hell", "werkstatt"] as const;
export const MAX_ROOMS = 20;
export const MAX_PER_ROLE = 8;

export interface Position { rolle: string; anzahl: number }
export interface Room { id: string; name: string; art: (typeof ROOM_KINDS)[number]; projekt?: string; stellen: Position[] }
export interface FirmPlan { name: string; stil: (typeof STYLES)[number]; raeume: Room[] }
export interface FirmDiff { added: string[]; removed: string[]; changed: string[] }

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

export function parseFirmPlan(raw: unknown, projects: string[]): { plan?: FirmPlan; errors: string[] } {
  if (!isObject(raw)) return { errors: ["Der Bauplan ist kein Objekt."] };
  const errors: string[] = [];
  const name = text(raw.name);
  if (!name) errors.push("name fehlt.");
  const stil = STYLES.find((s) => s === raw.stil);
  if (!stil) errors.push(`stil unbekannt: ${String(raw.stil)}. Erlaubt: ${STYLES.join(", ")}.`);
  const list = Array.isArray(raw.raeume) ? raw.raeume : [];
  if (list.length === 0) errors.push("raeume ist leer.");
  if (list.length > MAX_ROOMS) errors.push(`Höchstens ${MAX_ROOMS} Räume.`);
  const seen = new Set<string>();
  const raeume = list.map((item: unknown, i): Room => {
    const room = isObject(item) ? item : {};
    const id = text(room.id);
    const at = `Raum ${id || i + 1}`;
    if (!/^[a-z0-9-]{1,40}$/.test(id)) errors.push(`${at}: id darf nur a-z, 0-9 und - enthalten.`);
    if (seen.has(id)) errors.push(`${at}: id doppelt.`);
    seen.add(id);
    const art = ROOM_KINDS.find((k) => k === room.art);
    if (!art) errors.push(`${at}: art unbekannt: ${String(room.art)}.`);
    const projekt = text(room.projekt) || undefined;
    if (art === "workspace" && !projekt) errors.push(`${at}: projekt fehlt.`);
    if (projekt && !projects.includes(projekt)) errors.push(`${at}: Projekt nicht bekannt: ${projekt}.`);
    const stellen = (Array.isArray(room.stellen) ? room.stellen : []).map((p: unknown): Position => {
      const rolle = isObject(p) ? text(p.rolle) : "";
      const anzahl = isObject(p) ? Number(p.anzahl) : NaN;
      if (!rolle) errors.push(`${at}: rolle fehlt.`);
      if (!Number.isInteger(anzahl) || anzahl < 1 || anzahl > MAX_PER_ROLE) errors.push(`${at}: anzahl muss zwischen 1 und ${MAX_PER_ROLE} liegen.`);
      return { rolle, anzahl };
    });
    return { id, name: text(room.name) || id, art: art ?? "gemeinschaft", ...(projekt ? { projekt } : {}), stellen };
  });
  return errors.length || !stil ? { errors } : { plan: { name, stil, raeume }, errors: [] };
}

export function diffFirmPlan(old: FirmPlan, next: FirmPlan): FirmDiff {
  const before = new Map(old.raeume.map((r) => [r.id, JSON.stringify(r)]));
  const after = new Map(next.raeume.map((r) => [r.id, JSON.stringify(r)]));
  return {
    added: [...after.keys()].filter((id) => !before.has(id)),
    removed: [...before.keys()].filter((id) => !after.has(id)),
    changed: [...after.keys()].filter((id) => before.has(id) && before.get(id) !== after.get(id))
  };
}
```

## Prüfung

```bash
bun --cwd=proletariallm test test/firma/plan.test.ts
```

## Commit

```bash
git add proletariallm/src/core/firma/plan.ts proletariallm/test/firma/plan.test.ts
git commit -m "feat(firma): Bauplan prüfen und vergleichen"
```

---

# T02 – Agenten, Notizen und Akte

Jeder Agent hat einen Ordner. Gefeuerte wandern ins Archiv, gelöscht wird nichts.

## Schritt 1: Test

Neue Datei `proletariallm/test/firma/staff.test.ts`:

```ts
import { expect, test } from "bun:test";
import { appendFile } from "node:fs/promises";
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
```

## Schritt 2: Modul

Neue Datei `proletariallm/src/core/firma/staff.ts`:

```ts
import { appendFile, mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

export interface NewAgent { name: string; rolle: string; raum: string; beschreibung: string }
export interface Agent extends NewAgent { id: string }
export interface RecordEntry { auftrag: string; ergebnis: "bestanden" | "gescheitert" | "angehalten"; nachbesserungen: number; dauerMs: number; einwaende: string[]; at: number }
export interface RecordSummary { auftraege: number; quote: number | null; nachbesserungen: number }
/** Darunter sagt eine Quote nichts aus. */
export const MIN_JOBS_FOR_RATE = 5;
export const MAX_NOTES_CHARS = 6000;

const read = (path: string) => readFile(path, "utf8").catch((error: NodeJS.ErrnoException) => { if (error.code === "ENOENT") return ""; throw error; });

export class Staff {
  constructor(private readonly root: string) {}

  private dir(id: string): string {
    if (!/^[a-f0-9]{8}$/.test(id)) throw new Error(`Ungültige Agenten-Kennung: ${id}`);
    return join(this.root, "agenten", id);
  }

  async hire(agent: NewAgent): Promise<Agent> {
    if (!agent.name.trim() || !agent.rolle.trim()) throw new Error("Name und Rolle fehlen.");
    const hired: Agent = { ...agent, id: crypto.randomUUID().slice(0, 8) };
    await mkdir(this.dir(hired.id), { recursive: true });
    await writeFile(join(this.dir(hired.id), "agent.json"), JSON.stringify(hired, null, 2));
    return hired;
  }

  async list(): Promise<Agent[]> {
    const ids = await readdir(join(this.root, "agenten")).catch(() => [] as string[]);
    const agents = await Promise.all(ids.map(async (id) => {
      try { return JSON.parse(await readFile(join(this.dir(id), "agent.json"), "utf8")) as Agent; } catch { return undefined; }
    }));
    return agents.filter((a): a is Agent => a !== undefined).sort((a, b) => a.name.localeCompare(b.name, "de"));
  }

  async fire(id: string): Promise<void> {
    await mkdir(join(this.root, "archiv"), { recursive: true });
    await rename(this.dir(id), join(this.root, "archiv", id));
  }

  notes(id: string): Promise<string> { return read(join(this.dir(id), "notizen.md")); }

  async setNotes(id: string, text: string): Promise<void> {
    if (text.length > MAX_NOTES_CHARS) throw new Error(`Notizen zu lang, höchstens ${MAX_NOTES_CHARS} Zeichen.`);
    await writeFile(join(this.dir(id), "notizen.md"), text);
  }

  async record(id: string, entry: RecordEntry): Promise<void> {
    await appendFile(join(this.dir(id), "akte.jsonl"), `${JSON.stringify(entry)}\n`);
  }

  async records(id: string): Promise<RecordEntry[]> {
    return (await read(join(this.dir(id), "akte.jsonl"))).split("\n").flatMap((line) => {
      // Ein Absturz kann die letzte Zeile halb hinterlassen
      try { return line ? [JSON.parse(line) as RecordEntry] : []; } catch { return []; }
    });
  }
}

export function summarize(entries: RecordEntry[]): RecordSummary {
  const counted = entries.filter((e) => e.ergebnis !== "angehalten");
  const passed = counted.filter((e) => e.ergebnis === "bestanden").length;
  return {
    auftraege: counted.length,
    quote: counted.length < MIN_JOBS_FOR_RATE ? null : passed / counted.length,
    nachbesserungen: counted.reduce((sum, e) => sum + e.nachbesserungen, 0)
  };
}
```

## Prüfung

```bash
bun --cwd=proletariallm test test/firma/staff.test.ts
```

## Commit

```bash
git add proletariallm/src/core/firma/staff.ts proletariallm/test/firma/staff.test.ts
git commit -m "feat(firma): Agenten einstellen, Akte führen, feuern"
```

---

# T03 – Warteschlange mit Plätzen

Zustände `arbeitet`, `prueft` und `braucht_dich` belegen einen Platz. `next()` setzt den Status vor dem ersten `await`, damit zwei Abfragen nie denselben Platz bekommen.

## Schritt 1: Test

Neue Datei `proletariallm/test/firma/queue.test.ts`:

```ts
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
```

## Schritt 2: Modul

Neue Datei `proletariallm/src/core/firma/queue.ts`:

```ts
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

export type JobStatus = "wartet" | "arbeitet" | "prueft" | "braucht_dich" | "zur_abnahme" | "gescheitert" | "angehalten" | "fertig";
export interface NewJob { raum: string; agent: string; auftrag: string }
export interface Job extends NewJob { id: string; status: JobStatus; createdAt: number }

const ACTIVE: ReadonlySet<JobStatus> = new Set(["arbeitet", "prueft", "braucht_dich"]);

export class JobQueue {
  private jobs: Job[] = [];
  private saving: Promise<void> = Promise.resolve();

  constructor(private readonly file: string, public slots = 1) {}

  async load(): Promise<void> {
    const raw = await readFile(this.file, "utf8").catch((error: NodeJS.ErrnoException) => { if (error.code === "ENOENT") return "[]"; throw error; });
    // Nach einem Neustart läuft nichts mehr: nicht von selbst weitermachen
    this.jobs = (JSON.parse(raw) as Job[]).map((job) => (ACTIVE.has(job.status) ? { ...job, status: "angehalten" } : job));
  }

  list(): Job[] { return this.jobs.map((job) => ({ ...job })); }

  async add(job: NewJob): Promise<Job> {
    if (!job.auftrag.trim()) throw new Error("Der Auftrag ist leer.");
    const added: Job = { ...job, id: crypto.randomUUID().slice(0, 8), status: "wartet", createdAt: Date.now() };
    this.jobs.push(added);
    await this.save();
    return { ...added };
  }

  async next(): Promise<Job | undefined> {
    const active = this.jobs.filter((job) => ACTIVE.has(job.status));
    if (active.length >= this.slots) return undefined;
    const busy = new Set(active.map((job) => job.agent));
    const job = this.jobs.find((j) => j.status === "wartet" && !busy.has(j.agent));
    if (!job) return undefined;
    job.status = "arbeitet";
    await this.save();
    return { ...job };
  }

  async setStatus(id: string, status: JobStatus): Promise<void> {
    this.find(id).status = status;
    await this.save();
  }

  async moveToFront(id: string): Promise<void> {
    const job = this.find(id);
    if (job.status !== "wartet") throw new Error("Nur wartende Aufträge lassen sich vorziehen.");
    this.jobs = [job, ...this.jobs.filter((j) => j !== job)];
    await this.save();
  }

  private find(id: string): Job {
    const job = this.jobs.find((j) => j.id === id);
    if (!job) throw new Error(`Auftrag nicht gefunden: ${id}`);
    return job;
  }

  /** Nacheinander schreiben, erst daneben, dann umbenennen: ein Absturz hinterlässt keine halbe Datei. */
  private save(): Promise<void> {
    const text = JSON.stringify(this.jobs, null, 2);
    const write = async () => {
      await mkdir(dirname(this.file), { recursive: true });
      await writeFile(`${this.file}.tmp`, text);
      await rename(`${this.file}.tmp`, this.file);
    };
    const done = this.saving.then(write);
    this.saving = done.catch(() => undefined);
    return done;
  }
}
```

## Prüfung

```bash
bun --cwd=proletariallm test test/firma/queue.test.ts
```

## Commit

```bash
git add proletariallm/src/core/firma/queue.ts proletariallm/test/firma/queue.test.ts
git commit -m "feat(firma): Warteschlange mit einstellbaren Plätzen"
```

---

# T04 – Getrennte Workspaces

Eigene Arbeitskopie je Auftrag. In den Hauptbranch kommt sie nur über `acceptWorkspace`. Gepusht wird nie.

## Schritt 1: Test

Neue Datei `proletariallm/test/firma/workspace.test.ts`:

```ts
import { expect, test } from "bun:test";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { acceptWorkspace, createWorkspace, discardWorkspace } from "@/core/firma/workspace";
import { runProcess } from "@/runtime/tools/core/util";
import { tempDir } from "../helpers";

const git = async (cwd: string, ...args: string[]) => (await runProcess("git", ["-C", cwd, ...args])).stdout.trim();
async function setup() {
  const repo = await tempDir(); const root = await tempDir();
  await git(repo, "init", "-b", "main");
  await git(repo, "config", "user.name", "Test"); await git(repo, "config", "user.email", "test@example.org"); await git(repo, "config", "core.autocrlf", "false");
  await commit(repo, "eins\n");
  return { repo, root };
}
async function commit(dir: string, text: string) { await writeFile(join(dir, "a.txt"), text); await git(dir, "add", "a.txt"); await git(dir, "commit", "-m", "stand"); }

test("Arbeit bleibt im Workspace, bis sie abgenommen ist", async () => {
  const { repo, root } = await setup();
  const ws = await createWorkspace({ repo, root, agent: "jette", job: "j1" });
  expect(ws).toEqual({ repo, path: join(root, "workspaces", "jette", "j1"), branch: "firma/jette/j1", target: "main" });
  await commit(ws.path, "zwei\n");
  expect(await readFile(join(repo, "a.txt"), "utf8")).toBe("eins\n");
  expect(await acceptWorkspace(ws)).toEqual({ ok: true });
  expect(await readFile(join(repo, "a.txt"), "utf8")).toBe("zwei\n");
  expect(await git(repo, "branch", "--list", "firma/*")).toBe("");
});
test("Konflikt: Projekt bleibt unberührt, Workspace bleibt erhalten", async () => {
  const { repo, root } = await setup();
  const ws = await createWorkspace({ repo, root, agent: "jette", job: "j1" });
  await commit(ws.path, "agent\n"); await commit(repo, "tobi\n");
  expect(await acceptWorkspace(ws)).toEqual({ ok: false, reason: "konflikt" });
  expect(await readFile(join(repo, "a.txt"), "utf8")).toBe("tobi\n");
  expect(await git(repo, "status", "--porcelain")).toBe("");
  expect(await readFile(join(ws.path, "a.txt"), "utf8")).toBe("agent\n");
});
test("offene Änderungen und anderer Branch verhindern die Abnahme", async () => {
  const { repo, root } = await setup();
  const ws = await createWorkspace({ repo, root, agent: "jette", job: "j1" });
  await commit(ws.path, "zwei\n");
  await writeFile(join(repo, "a.txt"), "in Arbeit\n");
  expect(await acceptWorkspace(ws)).toEqual({ ok: false, reason: "offene_aenderungen" });
  await git(repo, "checkout", "--", "a.txt"); await git(repo, "checkout", "-b", "anders");
  expect(await acceptWorkspace(ws)).toEqual({ ok: false, reason: "anderer_branch" });
});
test("zwei Agenten im selben Projekt, einer wird verworfen", async () => {
  const { repo, root } = await setup();
  const a = await createWorkspace({ repo, root, agent: "jette", job: "j1" });
  const b = await createWorkspace({ repo, root, agent: "hein", job: "j2" });
  await writeFile(join(a.path, "a.txt"), "Müll\n");
  await discardWorkspace(a);
  expect(await git(repo, "branch", "--list", "firma/*")).toContain(b.branch);
  expect(await git(repo, "branch", "--list", "firma/*")).not.toContain(a.branch);
});
test("Kennung kann den Ordner nicht verlassen", async () => {
  const { repo, root } = await setup();
  await expect(createWorkspace({ repo, root, agent: "../x", job: "j1" })).rejects.toThrow("Ungültige Kennung");
});
```

## Schritt 2: Modul

Neue Datei `proletariallm/src/core/firma/workspace.ts`:

```ts
import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { runProcess } from "@/runtime/tools/core/util";

export interface Workspace { repo: string; path: string; branch: string; target: string }
export type MergeResult = { ok: true } | { ok: false; reason: "offene_aenderungen" | "anderer_branch" | "konflikt" };

async function git(cwd: string, ...args: string[]): Promise<string> {
  const r = await runProcess("git", ["-C", cwd, ...args], { timeoutMs: 120_000 });
  if (r.code !== 0) throw new Error(`git ${args[0]}: ${r.stderr.trim() || r.stdout.trim()}`);
  return r.stdout.trim();
}
const SAFE = /^[a-z0-9-]{1,60}$/;

export async function createWorkspace(options: { repo: string; root: string; agent: string; job: string }): Promise<Workspace> {
  const { repo, root, agent, job } = options;
  if (!SAFE.test(agent) || !SAFE.test(job)) throw new Error("Ungültige Kennung für den Workspace.");
  const target = await git(repo, "symbolic-ref", "--short", "HEAD").catch(() => { throw new Error("Im Projekt ist kein Branch ausgecheckt."); });
  const path = join(root, "workspaces", agent, job);
  const branch = `firma/${agent}/${job}`;
  await mkdir(dirname(path), { recursive: true });
  await git(repo, "worktree", "add", "-b", branch, path, "HEAD");
  return { repo, path, branch, target };
}

export async function acceptWorkspace(ws: Workspace): Promise<MergeResult> {
  if (await git(ws.path, "status", "--porcelain")) return { ok: false, reason: "offene_aenderungen" };
  if (await git(ws.repo, "status", "--porcelain", "--untracked-files=no")) return { ok: false, reason: "offene_aenderungen" };
  if ((await git(ws.repo, "symbolic-ref", "--short", "HEAD").catch(() => "")) !== ws.target) return { ok: false, reason: "anderer_branch" };
  try { await git(ws.repo, "merge", "--no-ff", "--no-edit", ws.branch); }
  catch (error) {
    if (!(await git(ws.repo, "ls-files", "--unmerged"))) throw error;
    await git(ws.repo, "merge", "--abort");
    return { ok: false, reason: "konflikt" };
  }
  await discardWorkspace(ws);
  return { ok: true };
}

export async function discardWorkspace(ws: Workspace): Promise<void> {
  await git(ws.repo, "worktree", "remove", "--force", ws.path);
  await git(ws.repo, "branch", "-D", ws.branch);
}
```

## Prüfung

```bash
bun --cwd=proletariallm test test/firma/workspace.test.ts
```

## Commit

```bash
git add proletariallm/src/core/firma/workspace.ts proletariallm/test/firma/workspace.test.ts
git commit -m "feat(firma): getrennte Workspaces mit Abnahme"
```

---

# T05 – Messen, ob ein zweiter Platz lohnt

Das Skript misst später am echten Modellserver. In dieser Aufgabe wird es nur geschrieben, nicht gestartet.

## Schritt 1: Test

Neue Datei `proletariallm/test/firma/measure.test.ts`:

```ts
import { expect, test } from "bun:test";
import { recommendSlots, throughput } from "@/core/firma/measure";

test("Durchsatz zählt alle Anfragen zusammen", () => {
  expect(throughput([{ tokens: 400, ms: 10_000 }, { tokens: 400, ms: 9_000 }], 10_000)).toBe(80);
  expect(throughput([], 0)).toBe(0);
});
test("zweiter Platz erst ab 20 % mehr Durchsatz", () => {
  expect(recommendSlots([{ slots: 1, tps: 30 }, { slots: 2, tps: 33 }])).toBe(1);
  expect(recommendSlots([{ slots: 1, tps: 30 }, { slots: 2, tps: 45 }])).toBe(2);
  expect(recommendSlots([])).toBe(1);
});
```

## Schritt 2: Modul

Neue Datei `proletariallm/src/core/firma/measure.ts`:

```ts
export interface Run { tokens: number; ms: number }

/** Durchsatz aller gleichzeitigen Anfragen zusammen, in Tokens pro Sekunde. */
export function throughput(runs: Run[], wallMs: number): number {
  return wallMs > 0 ? runs.reduce((sum, r) => sum + r.tokens, 0) / (wallMs / 1000) : 0;
}

/** Lohnt sich ein zweiter Platz? Erst ab 20 % mehr Durchsatz, sonst werden nur beide langsamer. */
export function recommendSlots(results: Array<{ slots: number; tps: number }>): number {
  const sorted = [...results].sort((a, b) => a.slots - b.slots);
  let best = sorted[0];
  for (const r of sorted.slice(1)) if (r.tps >= best.tps * 1.2) best = r;
  return best?.slots ?? 1;
}
```

## Schritt 3: Skript

Neue Datei `proletariallm/scripts/plaetze-messen.ts`:

```ts
import { recommendSlots, throughput, type Run } from "../src/core/firma/measure";

const [base = "http://localhost:8080/v1", model = "local", most = "2"] = process.argv.slice(2);

async function ask(n: number): Promise<Run> {
  const started = Date.now();
  const response = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    // Verschiedene Texte, sonst hilft der Prompt-Cache mit
    body: JSON.stringify({ model, max_tokens: 400, messages: [{ role: "user", content: `Aufgabe ${n}-${started}: Schreibe eine TypeScript-Klasse für einen LRU-Cache und erkläre sie.` }] })
  });
  if (!response.ok) throw new Error(`Server antwortet mit ${response.status}: ${(await response.text()).slice(0, 300)}`);
  const body = (await response.json()) as { usage?: { completion_tokens?: number } };
  return { tokens: body.usage?.completion_tokens ?? 0, ms: Date.now() - started };
}

await ask(0);
const results: Array<{ slots: number; tps: number }> = [];
for (let slots = 1; slots <= Number(most); slots += 1) {
  const started = Date.now();
  const runs = await Promise.all(Array.from({ length: slots }, (_, i) => ask(i + 1)));
  const tps = throughput(runs, Date.now() - started);
  results.push({ slots, tps });
  console.log(`${slots} gleichzeitig: ${tps.toFixed(1)} Tokens/s zusammen, ${(tps / slots).toFixed(1)} je Agent`);
}
console.log(`Empfehlung: ${recommendSlots(results)} Platz/Plätze`);
```

## Prüfung

```bash
bun --cwd=proletariallm test test/firma/measure.test.ts
```

## Commit

```bash
git add proletariallm/src/core/firma/measure.ts proletariallm/test/firma/measure.test.ts proletariallm/scripts/plaetze-messen.ts
git commit -m "feat(firma): Messung für gleichzeitige Agenten"
```

---

# T06 – Verläufe für das eigene Modell sammeln

Jede bestandene Plan-Aufgabe wird ein Trainingsbeispiel: Auftrag, Werkzeugaufrufe, Ergebnisse, Abschluss. Gespeichert wird nur der letzte, bestandene Versuch des Umsetzers, eine Zeile je Aufgabe, in `~/.proletaria/training/verlaeufe.jsonl`. Das Training selbst gehört nicht zu dieser Aufgabe.

## Schritt 1: Test

Neue Datei `proletariallm/test/training-traces.test.ts`:

```ts
import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createAppRuntime, shutdownRuntime } from "@/core/app/runtime";
import { TraceCollector, toTrainingMessages, type TraceInput } from "@/core/training/traces";
import { runProcess } from "@/runtime/tools/core/util";
import type { RuntimeMessage } from "@/shared/types";
import { tempDir } from "./helpers";

const message = (role: string, parts: unknown[]) => ({ id: "1", role, createdAt: "", parts }) as unknown as RuntimeMessage;
const history = (text = "Baue a") => [
  message("user", [{ type: "text", text }]),
  message("assistant", [{ type: "tool_call", toolName: "write", toolCallId: "c1", input: { file_path: "a.ts" } }]),
  message("tool", [{ type: "tool_result", toolName: "write", toolCallId: "c1", output: "ok" }]),
  message("assistant", [{ type: "text", text: "Fertig." }])
];
const trace = (text?: string): TraceInput => ({ taskId: "T01", repo: "/r", model: "m", system: "S", tools: [], messages: history(text), compacted: false });
const lines = async (file: string) => (await readFile(file, "utf8")).trim().split("\n").map((l) => JSON.parse(l));

test("Verlauf im Format fürs Training", () => {
  expect(toTrainingMessages("S", history())).toEqual([
    { role: "system", content: "S" },
    { role: "user", content: "Baue a" },
    { role: "assistant", content: "", tool_calls: [{ id: "c1", type: "function", function: { name: "write", arguments: { file_path: "a.ts" } } }] },
    { role: "tool", tool_call_id: "c1", content: "ok" },
    { role: "assistant", content: "Fertig." }
  ]);
});
test("nur Bestandenes, nur der letzte Versuch, nur einmal", async () => {
  const file = join(await tempDir(), "training", "verlaeufe.jsonl");
  const collector = new TraceCollector(file, () => undefined);
  collector.hold(trace("erster")); collector.hold(trace("zweiter"));
  expect(existsSync(file)).toBe(false);
  collector.passed("T01", "abc"); collector.passed("T01", "abc"); collector.passed("T02", "def");
  const saved = await lines(file);
  expect(saved).toHaveLength(1);
  expect(saved[0].messages[1].content).toBe("zweiter");
  expect(saved[0].meta).toMatchObject({ task: "T01", commit: "abc", repo: "/r", compacted: false });
});
test("Zugangsdaten landen nicht in der Sammlung", async () => {
  const file = join(await tempDir(), "v.jsonl"); const notices: string[] = [];
  const collector = new TraceCollector(file, (t) => notices.push(t));
  collector.hold(trace(`Schlüssel: ghp_${"a".repeat(36)}`)); collector.passed("T01", "abc");
  expect(existsSync(file)).toBe(false);
  expect(notices[0]).toContain("Zugangsdaten");
});
test("Schreibfehler hält den Plan nicht auf", async () => {
  const blocked = join(await tempDir(), "datei"); await writeFile(blocked, "x"); const notices: string[] = [];
  const collector = new TraceCollector(join(blocked, "v.jsonl"), (t) => notices.push(t));
  collector.hold(trace()); collector.passed("T01", "abc");
  expect(notices[0]).toContain("nicht gespeichert");
});

const F = "```";
const PLAN = `# T01 – Datei\n${F}bash\ngit add a.ts\ngit commit -m "feat: a"\n${F}\n`;
async function planRun(collect: boolean) {
  const cwd = await tempDir(); const home = await tempDir();
  const git = (...args: string[]) => runProcess("git", ["-C", cwd, ...args]);
  await git("init", "-b", "main"); await git("config", "user.name", "Test"); await git("config", "user.email", "test@example.org");
  await writeFile(join(cwd, "PLAN.md"), PLAN);
  await writeFile(join(cwd, ".mcp.json"), "{}");
  await git("add", "PLAN.md", ".mcp.json"); await git("commit", "-m", "start");
  if (!collect) { await Bun.write(join(cwd, ".proletaria", "settings.json"), JSON.stringify({ collectTraces: false })); }
  // Modellserver als Attrappe: Der Umsetzer schreibt eine Datei, der Prüfer ist zufrieden
  const server = Bun.serve({
    port: 0,
    async fetch(req) {
      const { messages } = (await req.json()) as { messages: Array<{ role: string; content: string }> };
      const say = (delta: unknown, finish_reason: string) => new Response(`data: ${JSON.stringify({ choices: [{ delta, finish_reason }] })}\n\ndata: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
      if (messages[0].content.includes("kritischer, fairer Code-Prüfer")) return say({ content: "URTEIL: OK" }, "stop");
      if (messages.some((m) => m.role === "tool")) return say({ content: "Geschrieben." }, "stop");
      return say({ tool_calls: [{ index: 0, id: "c1", function: { name: "write", arguments: JSON.stringify({ file_path: "a.ts", content: "export const a = 1;\n" }) } }] }, "tool_calls");
    }
  });
  const runtime = await createAppRuntime(cwd, { providerId: "openai-compatible", baseUrl: `http://localhost:${server.port}/v1`, model: "attrappe", home, fresh: true });
  try { expect((await runtime.services.runPlan!({ planPath: join(cwd, "PLAN.md") })).report).toContain("Fertig: T01"); }
  finally { await shutdownRuntime(runtime); server.stop(true); }
  return join(home, "training", "verlaeufe.jsonl");
}
test("Plan-Lauf mit echter Laufzeit speichert den Verlauf des Umsetzers", async () => {
  const saved = await lines(await planRun(true));
  expect(saved).toHaveLength(1);
  expect(saved[0].messages.map((m: { role: string }) => m.role)).toEqual(["system", "user", "assistant", "tool", "assistant"]);
  expect(saved[0].tools.map((t: { function: { name: string } }) => t.function.name)).toContain("run_checks");
  expect(saved[0].meta).toMatchObject({ task: "T01", model: "attrappe" });
}, 60_000);
test("abschaltbar je Projekt", async () => {
  expect(existsSync(await planRun(false))).toBe(false);
}, 60_000);
```

## Schritt 2: Modul

Neue Datei `proletariallm/src/core/training/traces.ts`:

```ts
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { ToolDefinition } from "@/runtime/tools";
import type { RuntimeMessage } from "@/shared/types";

export interface TraceInput { taskId: string; repo: string; model: string; system: string; tools: ToolDefinition[]; messages: RuntimeMessage[]; compacted: boolean }
export interface TrainingMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_calls?: Array<{ id: string; type: "function"; function: { name: string; arguments: Record<string, unknown> } }>;
  tool_call_id?: string;
}

/** Zugangsdaten gehören nicht ins Training: Das Modell könnte sie später wörtlich ausgeben. */
const SECRETS = /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk-[\w-]{20,}|gh[pousr]_\w{30,}|github_pat_\w{30,}|AKIA[0-9A-Z]{16}|xox[abprs]-[\w-]{10,}|hf_[A-Za-z]{30,})/;

export function toTrainingMessages(system: string, messages: RuntimeMessage[]): TrainingMessage[] {
  const visible = messages.filter((m) => m.metadata?.visibility !== "hidden_from_model");
  return [{ role: "system", content: system }, ...visible.flatMap((message): TrainingMessage[] => {
    const content = message.parts.flatMap((p) => (p.type === "text" ? [p.text] : p.type === "image" ? ["[Bild]"] : [])).join("\n");
    const calls = message.parts.flatMap((p) => (p.type === "tool_call" ? [{ id: p.toolCallId, type: "function" as const, function: { name: p.toolName, arguments: p.input } }] : []));
    const results = message.parts.flatMap((p): TrainingMessage[] => (p.type === "tool_result" ? [{ role: "tool", tool_call_id: p.toolCallId, content: p.output }] : []));
    return [...(content || calls.length ? [{ role: message.role, content, ...(calls.length ? { tool_calls: calls } : {}) }] : []), ...results];
  })];
}

/** Merkt sich je Aufgabe den letzten Versuch und schreibt ihn erst, wenn die Aufgabe bestanden ist. */
export class TraceCollector {
  private readonly open = new Map<string, TraceInput>();

  constructor(private readonly file: string, private readonly notice: (text: string) => void) {}

  hold(trace: TraceInput): void { this.open.set(trace.taskId, trace); }

  passed(taskId: string, commit: string): void {
    const trace = this.open.get(taskId);
    this.open.delete(taskId);
    if (!trace) return;
    const line = JSON.stringify({
      messages: toTrainingMessages(trace.system, trace.messages),
      tools: trace.tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.inputSchema ?? { type: "object", properties: {} } } })),
      meta: { task: taskId, repo: trace.repo, commit, model: trace.model, compacted: trace.compacted, at: new Date().toISOString() }
    });
    if (SECRETS.test(line)) { this.notice(`${taskId}: Verlauf nicht fürs Training gespeichert, er enthält Zugangsdaten.`); return; }
    try {
      mkdirSync(dirname(this.file), { recursive: true });
      appendFileSync(this.file, `${line}\n`);
    } catch (error) {
      // Der Plan ist wichtiger als die Sammlung
      this.notice(`Verlauf nicht gespeichert: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  clear(): void { this.open.clear(); }
}
```

## Schritt 3: Änderung in `proletariallm/src/core/app/runtime.ts`

Suche:

```ts
import { PLAN_SYSTEM_PROMPTS, planTools } from "@/core/plan/tools";
```

Ersetze durch:

```ts
import { PLAN_SYSTEM_PROMPTS, planTools } from "@/core/plan/tools";
import { TraceCollector } from "@/core/training/traces";
```

## Schritt 4: Änderung in `proletariallm/src/core/app/runtime.ts`

Suche:

```ts
  // Plan-Modus: jede Aufgabe und jede Prüfung bekommt einen Agenten mit leerem Kontext und nur den nötigen Werkzeugen
```

Ersetze durch:

```ts
  // Bestandene Aufgaben sind Trainingsdaten für ein eigenes Modell; sie bleiben auf diesem Rechner
  const traces = settings.collectTraces === false
    ? undefined
    : new TraceCollector(join(home, "training", "verlaeufe.jsonl"), (text) => eventSink.current?.onNotice?.(text));

  // Plan-Modus: jede Aufgabe und jede Prüfung bekommt einen Agenten mit leerem Kontext und nur den nötigen Werkzeugen
```

## Schritt 5: Änderung in `proletariallm/src/core/app/runtime.ts`

Suche:

```ts
    const main = labelled(label);
    const engine = new QueryEngine({
```

Ersetze durch:

```ts
    const main = labelled(label);
    const tools = planTools(job);
    const planSession = createStore(createSessionState(asSessionId(crypto.randomUUID()), job.repo, job.repo));
    const engine = new QueryEngine({
```

## Schritt 6: Änderung in `proletariallm/src/core/app/runtime.ts`

Suche:

```ts
      toolRegistry: createToolRegistry(planTools(job), { hooks }),
      appStore,
      sessionStore: createStore(createSessionState(asSessionId(crypto.randomUUID()), job.repo, job.repo)),
```

Ersetze durch:

```ts
      toolRegistry: createToolRegistry(tools, { hooks }),
      appStore,
      sessionStore: planSession,
```

## Schritt 7: Änderung in `proletariallm/src/core/app/runtime.ts`

Suche:

```ts
    if (result.stoppedBy === "aborted") throw new Error("Vom Nutzer angehalten.");
    return result.assistantText;
```

Ersetze durch:

```ts
    if (result.stoppedBy === "aborted") throw new Error("Vom Nutzer angehalten.");
    if (job.role === "umsetzer") {
      const { messages, context } = planSession.getState();
      traces?.hold({ taskId: job.taskId, repo: job.repo, model: appStore.getState().config.model, system: PLAN_SYSTEM_PROMPTS.umsetzer, tools, messages, compacted: Boolean(context.lastCompactedAt) });
    }
    return result.assistantText;
```

## Schritt 8: Änderung in `proletariallm/src/core/app/runtime.ts`

Suche:

```ts
    onEvent(event) {
      if (!("file" in event))
```

Ersetze durch:

```ts
    onEvent(event) {
      if (event.type === "done") traces?.passed(event.task, event.commit);
      if (event.type === "start" || event.type === "end") traces?.clear();
      if (!("file" in event))
```

## Schritt 9: Änderung in `proletariallm/src/config/settings.ts`

Suche:

```ts
  /** Zusatz zum System-Prompt */
```

Ersetze durch:

```ts
  /** Verläufe bestandener Plan-Aufgaben in ~/.proletaria/training sammeln, Standard an */
  collectTraces?: boolean;
  /** Zusatz zum System-Prompt */
```

## Schritt 10: README

In `proletariallm/README.md` direkt nach dem Codeblock mit `proletaria --plan PLAN.md --tasks T04-T06` einfügen:

```md
Verläufe bestandener Aufgaben landen als Trainingsdaten in `~/.proletaria/training/verlaeufe.jsonl` (nur auf diesem Rechner,
Verläufe mit erkannten Zugangsdaten werden übersprungen). Abschalten je Projekt: `"collectTraces": false` in den Settings.
```

## Prüfung

```bash
bun --cwd=proletariallm test test/training-traces.test.ts
bun --cwd=proletariallm test test/plan.test.ts
bun --cwd=proletariallm test test/plan-resume.test.ts
```

## Commit

```bash
git add proletariallm/src/core/training/traces.ts proletariallm/src/core/app/runtime.ts proletariallm/src/config/settings.ts proletariallm/test/training-traces.test.ts proletariallm/README.md
git commit -m "feat(training): Verläufe bestandener Plan-Aufgaben sammeln"
```
