# Firma, Teil 3: Aufgabe T02 in kleinen Schritten

Ein Raum kann einen Plan schon annehmen. Jetzt läuft der Plan dort auch: ausführen, zurückgeben, abnehmen. Ersetzt T02 aus `2026-12-28-firma-plaene-nachfolger.md`.

## Regeln für jede Aufgabe

- Der Code steht vollständig da und ist ausprobiert. Übernimm ihn wörtlich, ändere sonst nichts und baue keiner späteren Aufgabe vor.
- „Suche“ und „Ersetze durch“: genau diese Stelle mit `edit` ändern. „Neue Datei“ mit `write` anlegen. „Ans Ende“: unten anfügen, nichts löschen.
- Zuerst alle Änderungen der Aufgabe machen, dann einmal `run_checks`. Ein Lauf dauert etwa eine Minute.
- Schlägt etwas fehl, vergleiche deine Datei zuerst Zeile für Zeile mit der Aufgabe.

## Prüfung

```bash
bun run --cwd proletariallm check
bun --cwd=proletariallm test test/firma/
```

---

# U01 – Prüfbefehle des Projekts vor den Plan stellen

Ans Ende von `proletariallm/src/core/firma/order.ts`:

```ts
/** Ein fertiger Plan, dazu die Prüfbefehle des Projekts. Der Text des Plans bleibt, wie er ist. */
export function roomPlan(markdown: string, pruefen: string[]): string {
  if (!pruefen.length) return markdown;
  return ["## Prüfung", "```bash", ...pruefen, "```", "", markdown.replace(/^\uFEFF/, "")].join("\n");
}
```

Neue Datei `proletariallm/test/firma/planlauf.test.ts`:

```ts
import { expect, test } from "bun:test";
import { roomPlan } from "@/core/firma/order";
import { parsePlan } from "@/core/plan/parse";

const F = "```";
const PLAN = `# Regeln
- Kurz bleiben.

# T01 – Erste Aufgabe
Schreib etwas.

${F}bash
git add a.txt
git commit -m "feat: Eins"
${F}

# T02 – Zweite Aufgabe
Schreib noch etwas.

${F}bash
git add b.txt
git commit -m "feat: Zwei"
${F}
`;

test("Prüfbefehle des Projekts gelten auch für einen fertigen Plan", () => {
  expect(roomPlan(PLAN, [])).toBe(PLAN);
  for (const text of [PLAN, `\uFEFF${PLAN}`, PLAN.replaceAll("\n", "\r\n")]) {
    const plan = parsePlan(roomPlan(text, ["bun test"]));
    expect(plan.checks).toEqual(["bun test"]);
    expect(plan.tasks).toEqual(parsePlan(PLAN).tasks);
  }
});
```

## Commit

```bash
git add proletariallm/src/core/firma/order.ts proletariallm/test/firma/planlauf.test.ts
git commit -m "feat(firma): Prüfbefehle des Projekts gelten auch für Pläne"
```

---

# U02 – Halbfertiges beiseitelegen

Ans Ende von `proletariallm/src/core/firma/workspace.ts`:

```ts
/** Sichert als Datei, was nicht committet ist, und leert den Workspace. Committetes bleibt. */
export async function setAside(ws: Pick<Workspace, "path">, file: string): Promise<void> {
  await git(ws.path, "add", "-A");
  // Beim zweiten Versuch ist nichts mehr offen: die gesicherte Datei nicht mit einer leeren überschreiben
  if (!(await git(ws.path, "diff", "--cached", "--name-only"))) return;
  await git(ws.path, "diff", "--cached", "--binary", `--output=${file}`);
  await resetWorkspace(ws);
}
```

Suche in `proletariallm/test/firma/planlauf.test.ts`:

```ts
import { roomPlan } from "@/core/firma/order";
import { parsePlan } from "@/core/plan/parse";
```

Ersetze durch:

```ts
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { roomPlan } from "@/core/firma/order";
import { setAside } from "@/core/firma/workspace";
import { parsePlan } from "@/core/plan/parse";
import { tempDir } from "../helpers";
import { git, project } from "./model";
```

Ans Ende von `proletariallm/test/firma/planlauf.test.ts`:

```ts
test("Halbfertiges wird gesichert und lässt sich wieder anwenden", async () => {
  const dir = await project("http://127.0.0.1:1/v1");
  const file = join(await tempDir("plm-diff-"), "runde-1.diff");
  const bytes = Buffer.from([0, 1, 2, 255, 0, 10]);
  await writeFile(join(dir, "a.txt"), "anders\n");
  await writeFile(join(dir, "neu.txt"), "neu\n");
  await writeFile(join(dir, "bild.bin"), bytes);
  await setAside({ path: dir }, file);
  expect((await readFile(join(dir, "a.txt"), "utf8")).trim()).toBe("alt");
  expect(existsSync(join(dir, "neu.txt"))).toBe(false);
  await setAside({ path: dir }, file);
  await git(dir, "apply", file);
  expect((await readFile(join(dir, "a.txt"), "utf8")).trim()).toBe("anders");
  expect(await readFile(join(dir, "bild.bin"))).toEqual(bytes);
});
```

## Commit

```bash
git add proletariallm/src/core/firma/workspace.ts proletariallm/test/firma/planlauf.test.ts
git commit -m "feat(firma): Halbfertiges sichern und den Workspace leeren"
```

---

# U03 – Den Fortschritt mitzählen

Suche in `proletariallm/src/core/firma/queue.ts`:

```ts
import type { Workspace } from "./workspace";
```

Ersetze durch:

```ts
import type { PlanEvent } from "@/core/plan/events";
import type { Workspace } from "./workspace";
```

Ans Ende von `proletariallm/src/core/firma/queue.ts`:

```ts
/** Arbeitet der Auftrag noch die Aufgaben eines Plans ab? */
export const inPlan = (job: Pick<Job, "plan">): boolean => Boolean(job.plan && !job.plan.fertig);

/** Der Stand nach einem Ereignis. „start“ nennt nur die Aufgaben, die noch offen sind. */
export function nextStand(stand: PlanStand, event: PlanEvent): PlanStand {
  if (event.type === "start") return { ...stand, erledigt: stand.gesamt - event.tasks.length };
  if (event.type === "phase") return { ...stand, aufgabe: event.task };
  if (event.type === "done") return { ...stand, erledigt: stand.erledigt + 1 };
  return stand;
}
```

Suche in `proletariallm/test/firma/planlauf.test.ts`:

```ts
import { setAside } from "@/core/firma/workspace";
```

Ersetze durch:

```ts
import { inPlan, nextStand } from "@/core/firma/queue";
import { setAside } from "@/core/firma/workspace";
```

Ans Ende von `proletariallm/test/firma/planlauf.test.ts`:

```ts
test("Der Stand zählt mit, auch nach einer Unterbrechung", () => {
  let stand = nextStand({ erledigt: 0, gesamt: 3 }, { type: "start", file: "p.md", tasks: [{ id: "T02", title: "b" }, { id: "T03", title: "c" }], at: 1 });
  expect(stand).toEqual({ erledigt: 1, gesamt: 3 });
  stand = nextStand(stand, { type: "phase", task: "T02", phase: "umsetzen", attempt: 0, at: 2 });
  stand = nextStand(stand, { type: "problem", task: "T02", text: "rot", at: 3 });
  expect(stand).toEqual({ erledigt: 1, gesamt: 3, aufgabe: "T02" });
  expect(nextStand(stand, { type: "done", task: "T02", commit: "abc", at: 4 }).erledigt).toBe(2);
  const plan = { datei: "p.md", titel: "P", digest: "x" };
  expect([inPlan({}), inPlan({ plan }), inPlan({ plan: { ...plan, fertig: true } })]).toEqual([false, true, false]);
});
```

## Commit

```bash
git add proletariallm/src/core/firma/queue.ts proletariallm/test/firma/planlauf.test.ts
git commit -m "feat(firma): Fortschritt eines Plans mitzählen"
```

---

# U04 – Den Plan im Raum ausführen

Sieben Stellen in `proletariallm/src/core/firma/firma.ts`.

Suche in `proletariallm/src/core/firma/firma.ts`:

```ts
import { orderPlan } from "./order";
```

Ersetze durch:

```ts
import { orderPlan, roomPlan } from "./order";
```

Suche in `proletariallm/src/core/firma/firma.ts`:

```ts
import { JobQueue, type Job, type PlanRef, type PlanStand } from "./queue";
```

Ersetze durch:

```ts
import { inPlan, JobQueue, nextStand, type Job, type PlanRef, type PlanStand } from "./queue";
```

Suche in `proletariallm/src/core/firma/firma.ts`:

```ts
    let attempt = 0;
```

Ersetze durch:

```ts
    /** Höchster Versuch je Aufgabe */
    const attempts = new Map<string, number>();
    const planned = inPlan(job);
    let stand = job.stand;
```

Suche in `proletariallm/src/core/firma/firma.ts`:

```ts
          if (event.type !== "plan") return;
```

Ersetze durch:

```ts
          if (event.type !== "plan") return;
          const next = planned && stand ? nextStand(stand, event.event) : stand;
          if (next !== stand) {
            stand = next;
            updates = updates.then(() => this.queue.update(job.id, { stand: next })).then(() => this.deps.changed()).catch(() => undefined);
          }
```

Suche in `proletariallm/src/core/firma/firma.ts`:

```ts
          attempt = Math.max(attempt, event.event.attempt);
```

Ersetze durch:

```ts
          attempts.set(event.event.task, Math.max(attempts.get(event.event.task) ?? 0, event.event.attempt));
```

Suche in `proletariallm/src/core/firma/firma.ts`:

```ts
nachbesserungen: attempt, dauerMs
```

Ersetze durch:

```ts
nachbesserungen: [...attempts.values()].reduce((sum, n) => sum + n, 0), dauerMs
```

Suche in `proletariallm/src/core/firma/firma.ts`:

```ts
    await this.queue.update(job.id, { status: outcome === "done" ? "zur_abnahme" : outcome === "failed" ? "gescheitert" : "angehalten", bericht: report });
```

Ersetze durch:

```ts
    const finished = planned && outcome === "done" && job.plan && stand ? { plan: { ...job.plan, fertig: true }, stand: { erledigt: stand.gesamt, gesamt: stand.gesamt } } : {};
    await this.queue.update(job.id, { status: outcome === "done" ? "zur_abnahme" : outcome === "failed" ? "gescheitert" : "angehalten", bericht: report, ...finished });
```

Suche in `proletariallm/src/core/firma/firma.ts`:

```ts
    await writeFile(plan, orderPlan({ id: job.id, runde: job.runde, auftrag: job.auftrag, hinweis: job.hinweis, pruefen: setup.pruefen }));
```

Ersetze durch:

```ts
    const auftrag = job.plan ? `Nachbessern am fertigen Plan „${job.plan.titel}“.\nAlle Aufgaben sind umgesetzt, ändere nur, was die Rückmeldung verlangt.` : job.auftrag;
    await writeFile(plan, inPlan(job) ? roomPlan(await readFile(join(folder, "plan.md"), "utf8"), setup.pruefen) : orderPlan({ id: job.id, runde: job.runde, auftrag, hinweis: job.hinweis, pruefen: setup.pruefen }));
```

Suche in `proletariallm/test/firma/planlauf.test.ts`:

```ts
import { git, project } from "./model";
```

Ersetze durch:

```ts
import { Firma } from "@/core/firma/firma";
import type { WorkerEvent } from "@/core/firma/protocol";
import type { PlanEvent } from "@/core/plan/events";
import { planDigest } from "@/core/plan/overview";
import { git, project } from "./model";
import { office } from "./office";
```

Ans Ende von `proletariallm/test/firma/planlauf.test.ts`:

```ts
/** Ein Büro, dessen Raum „eins“ gerade den Plan bekommen hat. */
async function planned() {
  const o = await office();
  await writeFile(join(o.folders[0], "plan.md"), PLAN);
  const { id } = await o.firma.assignPlan("eins", "plan.md", planDigest(PLAN));
  return { ...o, id, first: await o.run(1) };
}
type Run = { emit(event: WorkerEvent): void };
const tell = (run: Run, ...events: PlanEvent[]) => { for (const event of events) run.emit({ type: "plan", event }); };
const start = (...ids: string[]): PlanEvent => ({ type: "start", file: "plan.md", tasks: ids.map((id) => ({ id, title: id })), at: 1 });
const phase = (task: string, attempt = 0): PlanEvent => ({ type: "phase", task, phase: "umsetzen", attempt, at: 1 });
const done = (task: string): PlanEvent => ({ type: "done", task, commit: "abc", at: 1 });
const lastCommits = (dir: string) => Bun.spawnSync(["git", "-C", dir, "log", "--format=%s"]).stdout.toString();

test("Ein Plan läuft Aufgabe für Aufgabe und wird als Ganzes abgenommen", async () => {
  const { firma, folders, id, first, commit, wait } = await planned();
  expect(parsePlan(first.plan).tasks.map((task) => task.id)).toEqual(["T01", "T02"]);
  tell(first, start("T01", "T02"), phase("T01"), phase("T01", 2), done("T01"), phase("T02", 1));
  await commit(first.order, "eins\n", "eins.txt");
  await Bun.sleep(100);
  expect((await firma.view()).auftraege[0].stand).toEqual({ erledigt: 1, gesamt: 2, aufgabe: "T02" });
  await commit(first.order, "zwei\n", "zwei.txt");
  tell(first, done("T02"));
  first.end("done");
  const job = await wait(id, "zur_abnahme");
  expect(job.stand).toEqual({ erledigt: 2, gesamt: 2 });
  expect(job.plan?.fertig).toBe(true);
  expect((await firma.view()).agenten[0].akte.nachbesserungen).toBe(3);
  await firma.accept(id);
  expect(existsSync(join(folders[0], "eins.txt")) && existsSync(join(folders[0], "zwei.txt"))).toBe(true);
});

test("Nach dem Neustart geht es mit demselben Plan im selben Workspace weiter", async () => {
  const { firma, deps, id, first, commit, run, wait } = await planned();
  tell(first, start("T01", "T02"), phase("T01"), done("T01"), phase("T02"));
  await commit(first.order, "eins\n", "eins.txt");
  firma.stop(id);
  await wait(id, "angehalten");
  const again = new Firma(deps);
  await again.load();
  await again.resume(id);
  const second = await run(2);
  expect(second.order.plan).toBe(first.order.plan);
  expect(second.order.workspace).toBe(first.order.workspace);
  expect(lastCommits(second.order.workspace)).toContain("Arbeit");
  second.end("stopped");
  await again.close();
});

test("Ein bestandener Plan kommt als eine Aufgabe zurück", async () => {
  const { firma, id, first, commit, run, wait } = await planned();
  await commit(first.order);
  tell(first, start("T01", "T02"), phase("T01"));
  first.end("done");
  await wait(id, "zur_abnahme");
  await firma.sendBack(id, "Mach die Schrift größer.");
  const second = await run(2);
  expect(parsePlan(second.plan).tasks.map((task) => task.id)).toEqual(["A1"]);
  expect(second.plan).toContain("Mach die Schrift größer.");
  tell(second, start("A1"), phase("A1"));
  second.end("done");
  expect((await wait(id, "zur_abnahme")).stand).toEqual({ erledigt: 2, gesamt: 2 });
});
```

## Commit

```bash
git add proletariallm/src/core/firma/firma.ts proletariallm/test/firma/planlauf.test.ts
git commit -m "feat(firma): Pläne laufen im Raum Aufgabe für Aufgabe"
```

---

# U05 – Einen Plan mittendrin zurückgeben

Die fertigen Aufgaben bleiben, die angefangene beginnt sauber von vorn.

Suche in `proletariallm/src/core/firma/queue.ts`:

```ts
/** alle Aufgaben bestanden */ fertig?: boolean }
```

Ersetze durch:

```ts
/** alle Aufgaben bestanden */ fertig?: boolean; /** zu dieser Aufgabe gehört der Hinweis */ zurueck?: string }
```

Suche in `proletariallm/src/core/firma/firma.ts`:

```ts
import { acceptWorkspace, createWorkspace, discardWorkspace, saveDiff, saveWorkspace, workspaceDiff } from "./workspace";
```

Ersetze durch:

```ts
import { acceptWorkspace, createWorkspace, discardWorkspace, saveDiff, saveWorkspace, setAside, workspaceDiff } from "./workspace";
```

Suche in `proletariallm/src/core/firma/firma.ts`:

```ts
      if (job.workspace) await saveWorkspace(job.workspace, `Zwischenstand ${id}.${job.runde}`);
```

Ersetze durch:

```ts
      if (job.workspace && inPlan(job)) await setAside(job.workspace, join(this.folder(id), `runde-${job.runde}.diff`));
      else if (job.workspace) await saveWorkspace(job.workspace, `Zwischenstand ${id}.${job.runde}`);
```

Suche in `proletariallm/src/core/firma/firma.ts`:

```ts
      await this.queue.update(id, { status: "wartet", runde: job.runde + 1, hinweis });
```

Ersetze durch:

```ts
      const plan = job.plan && { ...job.plan, zurueck: job.stand?.aufgabe };
      await this.queue.update(id, { status: "wartet", runde: job.runde + 1, hinweis, ...(plan ? { plan } : {}) });
```

Suche in `proletariallm/src/core/firma/firma.ts`:

```ts
  /** Legt Workspace, Plan und Auftragsdatei an. */
```

Ersetze durch:

```ts
  /** Rückmeldung mitten im Plan. Der Plan bleibt unverändert, deshalb steht sie vor der Aufgabe. */
  private async feedback(job: Job): Promise<{ umsetzer: string; pruefer: string }> {
    // Ist die Aufgabe inzwischen bestanden, hat sich der Hinweis erledigt
    if (!inPlan(job) || !job.hinweis || job.plan?.zurueck !== job.stand?.aufgabe) return { umsetzer: "", pruefer: "" };
    const head = `Rückmeldung zu ${job.plan?.zurueck ?? "der nächsten Aufgabe"}, gilt nur für sie:\n`;
    const own = job.hinweis.split(FAILURE)[0].trim();
    const diff = await readFile(join(this.folder(job.id), `runde-${job.runde - 1}.diff`), "utf8").catch(() => "");
    const umsetzer = [head + job.hinweis, diff && `So sah der letzte Versuch aus. Er wurde zurückgenommen:\n${diff}`].filter(Boolean).join("\n\n").slice(0, MAX_HINT);
    return { umsetzer, pruefer: own && head + own };
  }

  /** Legt Workspace, Plan und Auftragsdatei an. */
```

Suche in `proletariallm/src/core/firma/firma.ts`:

```ts
    const introduce = ({ name, beschreibung }: Agent) => `Du heißt ${name}. ${beschreibung}`;
```

Ersetze durch:

```ts
    const introduce = ({ name, beschreibung }: Agent) => `Du heißt ${name}. ${beschreibung}`;
    const back = await this.feedback(job);
```

Suche in `proletariallm/src/core/firma/firma.ts`:

```ts
      umsetzer: [introduce(agent), notizen && `Deine Notizen aus früheren Aufträgen:\n${notizen}`].filter(Boolean).join("\n\n"),
      pruefer: tester ? introduce(tester) : ""
```

Ersetze durch:

```ts
      umsetzer: [introduce(agent), notizen && `Deine Notizen aus früheren Aufträgen:\n${notizen}`, back.umsetzer].filter(Boolean).join("\n\n"),
      pruefer: [tester ? introduce(tester) : "", back.pruefer].filter(Boolean).join("\n\n")
```

Ans Ende von `proletariallm/test/firma/planlauf.test.ts`:

```ts
test("Zurückgeben mitten im Plan: Fertiges bleibt, Angefangenes beginnt sauber", async () => {
  const { firma, root, id, first, commit, run, wait } = await planned();
  tell(first, start("T01", "T02"), phase("T01"), done("T01"), phase("T02"));
  await commit(first.order, "eins\n", "eins.txt");
  await writeFile(join(first.order.workspace, "halb.txt"), "halbfertig\n");
  first.end("failed", "Test rot");
  await wait(id, "gescheitert");
  await firma.sendBack(id, "Nimm die kurze Form.");
  const { order } = await run(2);
  expect(existsSync(join(order.workspace, "eins.txt"))).toBe(true);
  expect(existsSync(join(order.workspace, "halb.txt"))).toBe(false);
  expect(await readFile(join(root, "auftraege", id, "runde-1.diff"), "utf8")).toContain("+halbfertig");
  for (const text of ["Rückmeldung zu T02", "Nimm die kurze Form.", "Test rot", "+halbfertig"]) expect(order.umsetzer).toContain(text);
  expect(order.pruefer).toContain("Nimm die kurze Form.");
  expect(order.pruefer).not.toContain("Test rot");
  expect(order.pruefer).not.toContain("halbfertig");
});

test("Der Hinweis fällt weg, sobald seine Aufgabe bestanden ist", async () => {
  const { firma, id, first, run, wait } = await planned();
  tell(first, start("T01", "T02"), phase("T01"));
  first.end("failed", "Test rot");
  await wait(id, "gescheitert");
  await firma.sendBack(id, "Nimm die kurze Form.");
  const second = await run(2);
  tell(second, start("T01", "T02"), phase("T01"), done("T01"), phase("T02"));
  second.end("stopped");
  await wait(id, "angehalten");
  await firma.resume(id);
  expect((await run(3)).order.umsetzer).not.toContain("Nimm die kurze Form.");
});
```

## Commit

```bash
git add proletariallm/src/core/firma/queue.ts proletariallm/src/core/firma/firma.ts proletariallm/test/firma/planlauf.test.ts
git commit -m "feat(firma): Pläne mittendrin zurückgeben"
```

---

# U06 – Korrigierter Plan, Konflikt und Doppelklick

`assignPlan` und `sendBack` lesen den Plan künftig über dieselbe Methode `readPlan`.

Suche in `proletariallm/src/core/firma/firma.ts`:

```ts
    const overview = await inspectPlan(projekt, datei);
    const markdown = await readFile(join(projekt, overview.file), "utf8");
    if (planDigest(markdown) !== digest) throw new Error("Der Plan hat sich geändert, seit du ihn angesehen hast. Sieh ihn dir noch einmal an.");
    const stand: PlanStand = { erledigt: overview.tasks.filter((t) => t.committed).length, gesamt: overview.tasks.length };
    if (stand.erledigt === stand.gesamt) throw new Error("In diesem Plan ist nichts mehr offen.");
    const same = this.open().find((job) => job.plan && job.plan.datei === overview.file && this.room(job.raum)?.projekt && folderKey(this.room(job.raum)!.projekt!) === folderKey(projekt));
    if (same) throw new Error(`Dieser Plan liegt schon bei ${(await this.staff.list()).find((a) => a.id === same.agent)?.name ?? "jemandem"}.`);
```

Ersetze durch:

```ts
    const { markdown, plan, stand } = await this.readPlan(projekt, datei, digest);
    const staff = await this.staff.list();
    if (this.staffing || !staff.some((a) => a.id === agent.id && a.raum === agent.raum)) throw new Error("Am Team hat sich gerade etwas geändert. Gib den Plan noch einmal.");
    const key = `${folderKey(projekt)}|${plan.datei}`;
    if (this.assigning.has(key)) throw new Error("Dieser Plan wird gerade übergeben.");
    const same = this.open().find((job) => job.plan?.datei === plan.datei && folderKey(this.room(job.raum)?.projekt ?? "") === folderKey(projekt));
    if (same) throw new Error(`Dieser Plan liegt schon bei ${staff.find((a) => a.id === same.agent)?.name ?? "jemandem"}.`);
    this.assigning.add(key);
```

Suche in `proletariallm/src/core/firma/firma.ts`:

```ts
    await mkdir(this.folder(id), { recursive: true });
    await writeFile(join(this.folder(id), "plan.md"), markdown);
    const job = await this.queue.add({ raum: agent.raum, agent: agent.id, auftrag: `Plan: ${overview.title}`, id, plan: { datei: overview.file, titel: overview.title, digest }, stand });
    this.deps.changed();
    this.kick();
    return job;
  }
```

Ersetze durch:

```ts
    try {
      await mkdir(this.folder(id), { recursive: true });
      await writeFile(join(this.folder(id), "plan.md"), markdown);
      const job = await this.queue.add({ raum: agent.raum, agent: agent.id, auftrag: `Plan: ${plan.titel}`, id, plan, stand });
      this.deps.changed();
      this.kick();
      return job;
    } finally { this.assigning.delete(key); }
  }

  /** Liest einen Plan genau in der Fassung, die der Nutzer gesehen hat. */
  private async readPlan(projekt: string, datei: string, digest: string): Promise<{ markdown: string; plan: PlanRef; stand: PlanStand }> {
    const { file, title, tasks } = await inspectPlan(projekt, datei);
    const markdown = await readFile(join(projekt, file), "utf8");
    if (planDigest(markdown) !== digest) throw new Error("Der Plan hat sich geändert, seit du ihn angesehen hast. Sieh ihn dir noch einmal an.");
    const stand: PlanStand = { erledigt: tasks.filter((t) => t.committed).length, gesamt: tasks.length };
    if (stand.erledigt === stand.gesamt) throw new Error("In diesem Plan ist nichts mehr offen.");
    return { markdown, plan: { datei: file, titel: title, digest }, stand };
  }
```

Suche in `proletariallm/src/core/firma/firma.ts`:

```ts
  /** Angehalten, bevor es einen Prozess gab */
```

Ersetze durch:

```ts
  /** Pläne, die gerade übergeben werden: Ein Doppelklick gibt keinen zweimal */
  private readonly assigning = new Set<string>();
  /** Angehalten, bevor es einen Prozess gab */
```

Suche in `proletariallm/src/core/firma/firma.ts`:

```ts
  /** Zurück an den Agenten, mit einem Hinweis, was fehlt. */
  async sendBack(id: string, text: string): Promise<void> {
```

Ersetze durch:

```ts
  /** Zurück an den Agenten, mit einem Hinweis, was fehlt. digest: korrigierte Fassung des Plans übernehmen */
  async sendBack(id: string, text: string, digest?: string): Promise<void> {
```

Suche in `proletariallm/src/core/firma/firma.ts`:

```ts
      if (job.workspace && inPlan(job)) await setAside(
```

Ersetze durch:

```ts
      const projekt = this.room(job.raum)?.projekt;
      // Zuerst lesen: Passt die Fassung nicht, bleibt alles beim Alten
      const fresh = digest && projekt && job.plan && inPlan(job) ? await this.readPlan(projekt, job.plan.datei, digest) : undefined;
      if (job.workspace && inPlan(job)) await setAside(
```

Suche in `proletariallm/src/core/firma/firma.ts`:

```ts
      const plan = job.plan && { ...job.plan, zurueck: job.stand?.aufgabe };
      await this.queue.update(id, { status: "wartet", runde: job.runde + 1, hinweis, ...(plan ? { plan } : {}) });
```

Ersetze durch:

```ts
      const plan = job.plan && { ...job.plan, ...fresh?.plan, zurueck: job.stand?.aufgabe };
      const stand = fresh && job.stand ? { ...job.stand, gesamt: fresh.stand.gesamt } : job.stand;
      if (fresh) await writeFile(join(this.folder(id), "plan.md"), fresh.markdown);
      await this.queue.update(id, { status: "wartet", runde: job.runde + 1, hinweis, ...(plan ? { plan, stand } : {}) });
```

Suche in `proletariallm/src/core/firma/firma.ts`:

```ts
      // Neu ansetzen auf dem heutigen Stand; die alte Arbeit bleibt als Datei und als Vorlage
```

Ersetze durch:

```ts
      // In einem Plan stecken Stunden, den fängt niemand wegen eines Konflikts von vorn an
      if (job.plan) throw new Error(`Das Projekt hat sich inzwischen geändert, und die Arbeit passt nicht mehr dazu. Sie bleibt im Branch ${job.workspace.branch}. Führe ihn selbst zusammen und nimm danach ab, oder verwirf den Auftrag.`);
      // Neu ansetzen auf dem heutigen Stand; die alte Arbeit bleibt als Datei und als Vorlage
```

Ans Ende von `proletariallm/test/firma/planlauf.test.ts`:

```ts
test("Zurückgeben mit korrigiertem Plan: nur in der angesehenen Fassung", async () => {
  const { firma, root, folders, id, first, run, wait } = await planned();
  tell(first, start("T01", "T02"), phase("T01"), done("T01"), phase("T02"));
  first.end("failed", "Plan falsch");
  await wait(id, "gescheitert");
  const fixed = `${PLAN}\n# T03 – Dritte Aufgabe\nNoch etwas.\n\n${F}bash\ngit add c.txt\ngit commit -m "feat: Drei"\n${F}\n`;
  await writeFile(join(folders[0], "plan.md"), fixed);
  await expect(firma.sendBack(id, "", "0".repeat(64))).rejects.toThrow("geändert, seit du ihn angesehen hast");
  expect((await firma.view()).auftraege[0].status).toBe("gescheitert");
  expect(await readFile(join(root, "auftraege", id, "plan.md"), "utf8")).toBe(PLAN);
  await firma.sendBack(id, "", planDigest(fixed));
  expect((await run(2)).plan).toBe(fixed);
  const job = (await firma.view()).auftraege[0];
  expect(job.stand?.gesamt).toBe(3);
  expect(job.plan?.digest).toBe(planDigest(fixed));
});

test("Bei einem Konflikt geht von einem Plan nichts verloren", async () => {
  const { firma, folders, id, first, commit, wait } = await planned();
  await commit(first.order, "vom Agenten\n", "a.txt");
  tell(first, start("T01", "T02"), phase("T01"));
  first.end("done");
  await wait(id, "zur_abnahme");
  await writeFile(join(folders[0], "a.txt"), "von Hand\n");
  await git(folders[0], "commit", "-am", "Von Hand");
  await expect(firma.accept(id)).rejects.toThrow("Sie bleibt im Branch firma/");
  const [job] = (await firma.view()).auftraege;
  expect(job.status).toBe("zur_abnahme");
  expect(existsSync(first.order.workspace)).toBe(true);
  await git(folders[0], "merge", "-X", "theirs", "--no-edit", job.workspace!.branch);
  await firma.accept(id);
  expect((await firma.view()).auftraege[0].status).toBe("fertig");
});

test("Ein Doppelklick übergibt den Plan nur einmal", async () => {
  const { firma, folders, state } = await office();
  state.free = false;
  await writeFile(join(folders[0], "plan.md"), PLAN);
  const give = () => firma.assignPlan("eins", "plan.md", planDigest(PLAN));
  const results = await Promise.allSettled([give(), give()]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect((await firma.view()).auftraege).toHaveLength(1);
});
```

## Commit

```bash
git add proletariallm/src/core/firma/firma.ts proletariallm/test/firma/planlauf.test.ts
git commit -m "feat(firma): korrigierte Pläne, Konflikte und Doppelklicks"
```
