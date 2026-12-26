# Oberfläche, Stufe 2: Pläne – Implementierungsplan

> **Für Claude:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development oder superpowers:executing-plans. **Für ProletariaLLM:** Das Format passt zum Plan-Modus (`proletaria --plan`).

**Ziel:** Im Bereich „Pläne“ wählt man eine Plan-Datei, sieht vor dem Start, was passieren wird, startet sie und verfolgt jede Aufgabe bis zum Commit.

**Aufbau:** Der Plan-Modus meldet zusätzlich zum Text eigene Ereignisse (`PlanEvent`). `applyEvent` macht daraus den Lauf im gemeinsamen Zustand. Eine neue Übersicht liest Plan-Dateien, ohne etwas zu ändern.

**Technik:** wie Stufe 1, keine neuen Pakete.

**Entwurf:** `docs/superpowers/specs/2026-12-26-oberflaeche-design.md`, Bereich 2.

## So sieht es aus
```text
Pläne
  oberflaeche-stufe-2.md      2 von 6 erledigt
  PLAN.md                     fertig

oberflaeche-stufe-2.md
  ✓ T01  Plan-Modus meldet Ereignisse      6 min   a1b2c3d
  ✓ T02  Pläne finden und ansehen          4 min   d4e5f6a
  ● T03  Zustand des Laufs                 Prüfer liest · Korrektur 1 von 2
  ○ T04  Vermittler und Server
  Prüfbefehle: bun run … check · bun … test test/ui
  Von [T03] bis [T06]   [ Starten ]
  Jede bestandene Aufgabe wird lokal committet, nichts wird gepusht.
```
Klick auf eine Aufgabe klappt Beanstandungen und Arbeitsschritte auf. Während eines Laufs steht statt „Starten“ dort „Anhalten“.

## Festlegungen
- **Der Klick auf „Starten“ ist die Freigabe für den ganzen Lauf**, wie heute `proletaria --plan`. Darum stehen Prüfbefehle und Commit-Hinweis sichtbar daneben. Ändert sich die Datei nach dem Ansehen, startet nichts, bis man sie neu angesehen hat.
- Im Modus „Nur planen“ startet die Oberfläche keinen Plan.
- Es läuft immer nur eines: ein Plan oder ein Chat-Auftrag.
- Gelistet werden Pläne im gestarteten Ordner und seinen Unterordnern. Andere gehen weiter mit `/plan <datei>`; auch deren Lauf erscheint im Bereich.
- Nach einem Neustart des Programms ist der Verlauf eines Laufs weg. Was committet oder unterbrochen ist, erkennt die Übersicht weiter aus Git.
- Nicht enthalten: Pläne in der Oberfläche schreiben oder bearbeiten, mehrere Pläne gleichzeitig, automatisches Verwerfen von Änderungen.

## Regeln für jede Aufgabe
- Alle Pfade gelten ab dem Repo-Ordner, der Code liegt unter `proletariallm/`. Kurze Pfade wie `src/…` meinen `proletariallm/src/…`. Importe innerhalb von `src` mit `@/`, innerhalb von `ui/` relativ.
- Codeblöcke mit `ts` oder `tsx` wörtlich übernehmen. Blöcke mit `text` legen Namen, Typen und Verhalten fest, den Rumpf schreibst du.
- Test zuerst anlegen und scheitern sehen, dann den Code.
- Keine neuen Pakete, kein `dangerouslySetInnerHTML`, kein `any`.
- Dateien unter `src/client/web/ui` und `src/client/web/state.ts` laufen im Browser: aus `core` dort nur Typen importieren (`import type`).
- Texte deutsch, kurz, mit echten Umlauten. Das Terminal verhält sich wie bisher.

## Prüfbefehle für jede Aufgabe
```bash
bun run --cwd proletariallm check
bun --cwd=proletariallm test test/ui test/plan.test.ts test/plan-resume.test.ts
```

## Worauf die Abnahme besonders schaut
1. Anhalten in jeder Phase, auch während der letzten Prüfung: Der nächste Start macht bei derselben Aufgabe weiter (T01).
2. Start wird abgelehnt (offene Änderungen, kein Repo, Datei fehlt): Der Grund steht im Bereich „Pläne“, nicht nur im Chat (T01, T03).
3. Seite neu laden oder Sitzung wechseln: Der Lauf bleibt sichtbar (T03, T04).
4. Eine Anfrage nennt eine Datei außerhalb des Ordners oder einen seit dem Ansehen geänderten Plan: abgewiesen (T02, T04).
5. Ein langer Lauf mit Hunderten Schritten: Die Seite bleibt flüssig, der Stand beim Neuladen klein (T03).

---

# T01 – Plan-Modus meldet Ereignisse

**Warum:** Bisher gibt es nur Text. Außerdem gilt eine Aufgabe als gescheitert statt als unterbrochen, wenn man während ihrer letzten Prüfung anhält.

**Schritt 1.** Neue Datei `proletariallm/test/ui/plan-events.test.ts`:
```ts
import { expect, test } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { PlanEvent } from "@/core/plan/events";
import { runPlan, type AgentJob, type PlanDeps } from "@/core/plan/runner";
import { runProcess } from "@/runtime/tools/core/util";
import { tempDir } from "../helpers";

const F = "```";
const PLAN = `# T01 – Erste Datei\n${F}bash\ngit add a.ts\ngit commit -m "feat: a"\n${F}\n## Prüfung\n${F}bash\nbun test\n${F}\n`;

async function setup(over: Partial<PlanDeps> = {}) {
  const repo = await tempDir();
  await mkdir(repo, { recursive: true });
  const git = (...args: string[]) => runProcess("git", ["-C", repo, ...args]);
  await git("init", "-q"); await git("config", "user.name", "t"); await git("config", "user.email", "t@example.invalid");
  await writeFile(join(repo, "PLAN.md"), PLAN);
  await git("add", "."); await git("commit", "-qm", "start");
  const events: PlanEvent[] = [];
  let version = 0;
  const deps: PlanDeps = {
    runAgent: async (job: AgentJob) => {
      if (job.role === "pruefer") return "URTEIL: OK";
      await writeFile(join(repo, "a.ts"), `export const a = ${version += 1};\n`);
      return "fertig";
    },
    runCommand: async () => ({ ok: true, output: "" }),
    log: () => undefined,
    onEvent: (event) => events.push(event),
    ...over
  };
  return { repo, git, events, deps, run: () => runPlan({ planPath: join(repo, "PLAN.md"), cwd: repo }, deps) };
}
const short = (events: PlanEvent[]) => events.map((e) => (e.type === "phase" ? `${e.phase} ${e.attempt}` : e.type === "end" ? `end ${e.outcome}` : e.type));

test("ein glatter Lauf meldet Start, Phasen, Commit und Ende", async () => {
  const { run, events, git } = await setup();
  expect((await run()).ok).toBe(true);
  expect(short(events)).toEqual(["start", "umsetzen 0", "pruefen 0", "begutachten 0", "done", "end done"]);
  expect(events[0]).toMatchObject({ tasks: [{ id: "T01", title: "Erste Datei" }] });
  const head = (await git("rev-parse", "--short", "HEAD")).stdout.trim();
  expect(events.find((e) => e.type === "done")).toMatchObject({ task: "T01", commit: head });
});
test("ein Einwand wird gemeldet, danach kommt die Korrektur", async () => {
  let reviews = 0;
  const { run, events, repo, deps } = await setup();
  const original = deps.runAgent;
  deps.runAgent = async (job) => (job.role === "pruefer" && (reviews += 1) === 1 ? "a.ts: falscher Wert\nURTEIL: NACHBESSERN" : original(job));
  await run();
  expect(repo).toBeTruthy();
  expect(short(events)).toEqual(["start", "umsetzen 0", "pruefen 0", "begutachten 0", "problem", "umsetzen 1", "pruefen 1", "begutachten 1", "done", "end done"]);
  expect(events.find((e) => e.type === "problem")).toMatchObject({ task: "T01", text: expect.stringContaining("falscher Wert") });
});
test("Anhalten während der letzten Prüfung ist eine Unterbrechung, der nächste Start macht weiter", async () => {
  let stopped = false;
  let checks = 0;
  const { run, events, deps } = await setup({ aborted: () => stopped });
  deps.runCommand = async () => { checks += 1; stopped = checks === 3; return { ok: false, output: "rot" }; };
  expect((await run()).report).toContain("Unterbrochen bei T01");
  expect(short(events).at(-1)).toBe("end stopped");
  stopped = false;
  deps.runCommand = async () => ({ ok: true, output: "" });
  expect((await run()).ok).toBe(true);
});
test("ein abgelehnter Start nennt den Grund als Ende", async () => {
  const { run, events, repo } = await setup();
  await writeFile(join(repo, "fremd.txt"), "x");
  expect((await run()).ok).toBe(false);
  expect(short(events)).toEqual(["end failed"]);
  expect(events[0]).toMatchObject({ report: expect.stringContaining("fremd.txt") });
});
```

**Schritt 2.** Neue Datei `proletariallm/src/core/plan/events.ts`:
```ts
export type PlanPhase = "umsetzen" | "pruefen" | "begutachten";
export type PlanOutcome = "done" | "failed" | "stopped";

/** Fortschritt eines Plans. `at` ist die Uhrzeit in Millisekunden, damit Server und Browser dieselbe Dauer errechnen. */
export type PlanEvent =
  | { type: "start"; file: string; tasks: Array<{ id: string; title: string }>; at: number }
  | { type: "phase"; task: string; phase: PlanPhase; attempt: number; at: number }
  | { type: "problem"; task: string; text: string; at: number }
  | { type: "done"; task: string; commit: string; at: number }
  | { type: "end"; file: string; outcome: PlanOutcome; report: string; at: number };
```

**Schritt 3.** `src/core/plan/runner.ts` ergänzen:
```text
PlanDeps.onEvent?(event: PlanEvent): void
PlanDeps.aborted?(): boolean        hat der Nutzer angehalten?

start    nach confirm, mit genau den Aufgaben dieses Laufs (schon committete fehlen)
phase    umsetzen vor dem Umsetzer, pruefen vor der eigenen Prüfung danach, begutachten vor dem Prüfer (einmal, auch bei zweitem Versuch)
problem  bei jedem Rückschlag: offene Punkte der Prüfung bzw. Einwand des Prüfers, vollständig
done     nach dem Commit, commit = kurzer Hash
end      genau einmal bei jedem Ausgang von runPlan, auch vor dem Start (Datei fehlt, kein Repo, offene Änderungen, nichts zu tun)
         stopped bei Unterbrechung, failed bei anderem Misserfolg, sonst done; report wie im Ergebnis
file     options.planPath, unverändert
```
Nach der eigenen Prüfung `aborted()` fragen: Bei `true` genauso enden wie bei einem Fehler des Umsetzers (`interrupted`), der Merker im `.git`-Ordner bleibt liegen. Alle Texte an `log` bleiben, wie sie sind.

**Schritt 4.** Prüfen und committen:
```bash
git add proletariallm/test/ui/plan-events.test.ts proletariallm/src/core/plan
git commit -m "feat(plan): Fortschritt als Ereignisse melden"
```

---

# T02 – Pläne finden und ansehen

**Warum:** Vor dem Start soll man sehen, welche Aufgaben offen sind, welche Befehle laufen und ob etwas im Weg steht.

**Schritt 1.** Neue Datei `proletariallm/test/ui/plan-overview.test.ts`:
```ts
import { expect, test } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { inspectPlan, listPlans } from "@/core/plan/overview";
import { runProcess } from "@/runtime/tools/core/util";
import { tempDir } from "../helpers";

const F = "```";
const task = (id: string, file: string) => `# ${id} – Datei ${file}\n${F}bash\ngit add ${file}\ngit commit -m "feat: ${file}"\n${F}\n`;
const PLAN = `# Mein Vorhaben\n## Prüfung\n${F}bash\nbun test\n${F}\n${task("T01", "a.ts")}${task("T02", "b.ts")}`;

async function project() {
  const cwd = await tempDir();
  const git = (...args: string[]) => runProcess("git", ["-C", cwd, ...args]);
  await git("init", "-q"); await git("config", "user.name", "t"); await git("config", "user.email", "t@example.invalid");
  await mkdir(join(cwd, "docs", "plans"), { recursive: true });
  await mkdir(join(cwd, "node_modules", "x"), { recursive: true });
  await writeFile(join(cwd, ".gitignore"), "node_modules\n");
  await writeFile(join(cwd, "docs", "plans", "PLAN.md"), PLAN);
  await writeFile(join(cwd, "node_modules", "x", "PLAN.md"), PLAN);
  await writeFile(join(cwd, "README.md"), "# Projekt\n\n## A1 – nur eine Überschrift\n");
  await git("add", "."); await git("commit", "-qm", "start");
  return { cwd, git };
}

test("findet Pläne im Ordner, aber keine gewöhnlichen Texte und nichts aus node_modules", async () => {
  const { cwd } = await project();
  expect(await listPlans(cwd)).toEqual([{ file: "docs/plans/PLAN.md", title: "Mein Vorhaben", tasks: 2, committed: 0 }]);
});
test("zeigt Aufgaben, Prüfbefehle und was schon committet ist", async () => {
  const { cwd, git } = await project();
  await writeFile(join(cwd, "a.ts"), "1"); await git("add", "."); await git("commit", "-qm", "feat: a.ts");
  const plan = await inspectPlan(cwd, "docs/plans/PLAN.md");
  expect(plan).toMatchObject({ file: "docs/plans/PLAN.md", checks: ["bun test"], blocker: null, resume: null });
  expect(plan.tasks).toEqual([
    { id: "T01", title: "Datei a.ts", files: ["a.ts"], committed: true },
    { id: "T02", title: "Datei b.ts", files: ["b.ts"], committed: false }
  ]);
  expect((await listPlans(cwd))[0].committed).toBe(1);
});
test("offene Änderungen stehen als Hindernis da, die Kennung folgt dem Inhalt", async () => {
  const { cwd } = await project();
  const before = await inspectPlan(cwd, "docs/plans/PLAN.md");
  await writeFile(join(cwd, "docs", "plans", "PLAN.md"), `${PLAN}\n`);
  const after = await inspectPlan(cwd, "docs/plans/PLAN.md");
  expect(after.digest).not.toBe(before.digest);
  expect(after.blocker).toContain("docs/plans/PLAN.md");
});
test("nur gelistete Pläne lassen sich ansehen", async () => {
  const { cwd } = await project();
  for (const file of ["../PLAN.md", "README.md", "node_modules/x/PLAN.md", join(cwd, "docs/plans/PLAN.md")]) {
    await expect(inspectPlan(cwd, file)).rejects.toThrow("Plan nicht gefunden");
  }
});
```

**Schritt 2.** Neue Datei `src/core/plan/overview.ts`:
```text
interface PlanSummary { file: string; title: string; tasks: number; committed: number }
interface PlanOverview { file; title; digest: string; checks: string[]; tasks: Array<{ id; title; files: string[]; committed: boolean }>; blocker: string | null; resume: string | null }

listPlans(cwd): Promise<PlanSummary[]>
  .md-Dateien bis fünf Ordner tief, neueste zuerst. Übersprungen: Ordner mit Punkt am Anfang, node_modules, dist, build,
  Verknüpfungen, Dateien über 1 MB. Höchstens 2000 Dateien ansehen.
  Ein Plan ist es erst, wenn eine Aufgabe Dateien (git add) oder eine Commit-Nachricht nennt.
  file relativ zu cwd mit "/". title = erste Überschrift, die keine Aufgabe ist, sonst der Dateiname.
inspectPlan(cwd, file): Promise<PlanOverview>
  Nur Dateien, die listPlans nennt, sonst Error "Plan nicht gefunden: <file>".
  digest = SHA-256 des Inhalts. checks = alle Befehle des Laufs ohne Doppelte, in Reihenfolge.
  resume = id der unterbrochenen Aufgabe, wenn der nächste Start sie fortsetzt.
  blocker = derselbe Text, mit dem runPlan ablehnen würde (offene Änderungen, kein Repo), sonst null. Alles committet: null.
```
Die Entscheidung „committet, fortsetzen oder ablehnen“ steht heute in `runPlan`. Zieh sie in eine Funktion in `runner.ts`, die `runPlan` und `overview.ts` beide benutzen, statt sie zu kopieren.

**Schritt 3.** Prüfen und committen:
```bash
git add proletariallm/test/ui/plan-overview.test.ts proletariallm/src/core/plan
git commit -m "feat(plan): Pläne finden und vor dem Start ansehen"
```

---

# T03 – Zustand des Laufs

**Schritt 1.** Neue Datei `proletariallm/test/ui/plan-state.test.ts`:
```ts
import { expect, test } from "bun:test";
import type { PlanEvent } from "@/core/plan/events";
import { applyEvent, emptyState, planSteps, type UiEvent, type UiState } from "@/client/web/state";

const plan = (event: PlanEvent): UiEvent => ({ type: "plan", event });
const START = plan({ type: "start", file: "PLAN.md", tasks: [{ id: "T01", title: "Eins" }, { id: "T02", title: "Zwei" }], at: 0 });
const phase = (task: string, attempt: number, at: number) => plan({ type: "phase", task, phase: "umsetzen", attempt, at });
const step = (name: string, output = "ok"): UiEvent[] => [{ type: "tool_start", name, input: { file_path: "a.ts" } }, { type: "tool_end", status: "completed", output }];
const play = (events: UiEvent[], from: UiState = emptyState()) => events.reduce(applyEvent, from);

test("Aufgaben gehen von offen über laufend zu fertig, mit Dauer, Korrektur und Commit", () => {
  const running = play([START, phase("T01", 0, 1000), plan({ type: "problem", task: "T01", text: "Test rot", at: 2000 }), phase("T01", 1, 3000)]);
  expect(running.plan).toMatchObject({ file: "PLAN.md", running: true, outcome: null });
  expect(running.plan!.tasks).toMatchObject([{ id: "T01", status: "running", phase: "umsetzen", attempt: 1, problems: ["Test rot"] }, { id: "T02", status: "open" }]);
  const done = play([plan({ type: "done", task: "T01", commit: "abc1234", at: 61_000 })], running);
  expect(done.plan!.tasks[0]).toMatchObject({ status: "done", seconds: 60, commit: "abc1234" });
});
test("Ende: angehalten und gescheitert sind verschieden, der Bericht bleibt", () => {
  for (const outcome of ["stopped", "failed"] as const) {
    const state = play([START, phase("T01", 0, 0), plan({ type: "end", file: "PLAN.md", outcome, report: "Grund", at: 5 })]);
    expect(state.plan).toMatchObject({ running: false, outcome, report: "Grund" });
    expect(state.plan!.tasks.map((t) => t.status)).toEqual([outcome, "open"]);
  }
});
test("ein abgelehnter Start ersetzt einen alten Lauf und zeigt den Grund", () => {
  const old = play([START, plan({ type: "end", file: "PLAN.md", outcome: "done", report: "Fertig", at: 1 })]);
  const refused = play([plan({ type: "end", file: "B.md", outcome: "failed", report: "offene Änderungen", at: 2 })], old);
  expect(refused.plan).toMatchObject({ file: "B.md", running: false, tasks: [], report: "offene Änderungen" });
});
test("endet der Auftrag ohne Meldung des Plans, läuft er auch in der Anzeige nicht weiter", () => {
  const state = play([START, phase("T01", 0, 0), { type: "turn_end" }]);
  expect(state.plan).toMatchObject({ running: false, outcome: "failed" });
  expect(state.plan!.tasks[0].status).toBe("failed");
});
test("Schritte gehören zu ihrer Aufgabe und nur zu diesem Lauf", () => {
  const state = play([...step("T01 Umsetzer: read"), START, ...step("T01 Umsetzer: edit"), ...step("T01 Prüfer: read"), ...step("T010 Umsetzer: read"), ...step("read")]);
  expect(planSteps(state, "T01").map((s) => s.name)).toEqual(["T01 Umsetzer: edit", "T01 Prüfer: read"]);
});
test("fertige Aufgaben behalten nur kurze Ausgaben", () => {
  const long = "x".repeat(15_000);
  const state = play([START, phase("T01", 0, 0), ...step("T01 Umsetzer: read", long), ...step("read", long), plan({ type: "done", task: "T01", commit: "a", at: 1 })]);
  expect(planSteps(state, "T01")[0].output.length).toBeLessThan(1100);
  expect(state.items.at(-1)).toMatchObject({ output: long });
});
```

**Schritt 2.** `src/client/web/state.ts` ergänzen:
```text
type UiPlanStatus = "open" | "running" | "done" | "failed" | "stopped"
interface UiPlanTask { id; title; status: UiPlanStatus; phase: PlanPhase | null; attempt: number; problems: string[]; startedAt: number | null; seconds: number | null; commit: string | null }
interface UiPlanRun { file: string; running: boolean; outcome: PlanOutcome | null; report: string; tasks: UiPlanTask[]; from: number }
  from = Zahl der Einträge im Verlauf beim Start; ältere Schritte gehören nicht zu diesem Lauf
UiState.plan: UiPlanRun | null      in emptyState null
UiEvent: { type: "plan"; event: PlanEvent }
planSteps(state: UiState, task: string): Array<Extract<UiItem, { kind: "tool" }>>      Name beginnt mit "<task> "
```
`seconds` zählt ab der ersten Phase der Aufgabe, gerundet. Bei `done` werden Ausgaben der Schritte dieser Aufgabe auf 1000 Zeichen gekürzt, mit dem vorhandenen Hinweis „[gekürzt]“. `turn_end` beendet einen noch laufenden Plan als `failed`.

**Schritt 3.** Prüfen und committen:
```bash
git add proletariallm/test/ui/plan-state.test.ts proletariallm/src/client/web
git commit -m "feat(ui): Zustand eines Plan-Laufs"
```

---

# T04 – Vermittler, Laufzeit und Server

**Schritt 1.** Neue Datei `proletariallm/test/ui/plan-hub.test.ts`:
```ts
import { afterEach, expect, test } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createUiHub } from "@/client/web";
import { startUiServer } from "@/client/web/server";
import { createAppRuntime, shutdownRuntime, type AppRuntime } from "@/core/app/runtime";
import { runProcess } from "@/runtime/tools/core/util";
import { tempDir } from "../helpers";

let runtime: AppRuntime | undefined;
let stop: (() => void) | undefined;
afterEach(async () => { stop?.(); stop = undefined; if (runtime) await shutdownRuntime(runtime); runtime = undefined; });

const F = "```";
const PLAN = `# T01 – Eins\n${F}bash\ngit add a.ts\ngit commit -m "feat: a"\n${F}\n`;

async function setup() {
  const cwd = await tempDir();
  await mkdir(cwd, { recursive: true });
  const git = (...args: string[]) => runProcess("git", ["-C", cwd, ...args]);
  await git("init", "-q"); await git("config", "user.name", "t"); await git("config", "user.email", "t@example.invalid");
  await writeFile(join(cwd, "PLAN.md"), PLAN);
  await writeFile(join(cwd, ".gitignore"), ".proletaria\n");
  await git("add", "."); await git("commit", "-qm", "start");
  runtime = await createAppRuntime(cwd, { providerId: "stub-local", fresh: true });
  return { cwd, hub: createUiHub(runtime) };
}
const idle = async (hub: ReturnType<typeof createUiHub>) => { for (let i = 0; i < 1000 && hub.snapshot().running; i += 1) await Bun.sleep(10); expect(hub.snapshot().running).toBe(false); };

test("Starten meldet den Lauf, und er bleibt beim Sitzungswechsel sichtbar", async () => {
  const { hub } = await setup();
  const { digest } = await hub.plan("PLAN.md");
  await hub.handle({ type: "start_plan", file: "PLAN.md", digest });
  expect(hub.snapshot().running).toBe(true);
  await expect(hub.handle({ type: "start_plan", file: "PLAN.md", digest })).rejects.toThrow("arbeitet noch");
  await idle(hub);
  // Der Test-Anbieter ändert keine Datei, also scheitert die Aufgabe
  expect(hub.snapshot().plan).toMatchObject({ file: "PLAN.md", running: false, outcome: "failed", tasks: [{ id: "T01", status: "failed", attempt: 2 }] });
  await hub.handle({ type: "new_session" });
  expect(hub.snapshot().plan).toMatchObject({ file: "PLAN.md", outcome: "failed" });
}, 60_000);
test("ein seit dem Ansehen geänderter Plan startet nicht", async () => {
  const { cwd, hub } = await setup();
  const { digest } = await hub.plan("PLAN.md");
  await writeFile(join(cwd, "PLAN.md"), PLAN.replace("Eins", "Etwas anderes"));
  await expect(hub.handle({ type: "start_plan", file: "PLAN.md", digest })).rejects.toThrow("geändert");
  expect(hub.snapshot().running).toBe(false);
}, 60_000);
test("im Modus „Nur planen“ startet kein Plan, auch nicht über den Chat", async () => {
  const { hub } = await setup();
  const { digest } = await hub.plan("PLAN.md");
  await hub.handle({ type: "set_mode", mode: "plan" });
  await expect(hub.handle({ type: "start_plan", file: "PLAN.md", digest })).rejects.toThrow("Nur planen");
  await hub.handle({ type: "send", text: "/plan PLAN.md" });
  await idle(hub);
  expect(JSON.stringify(hub.snapshot().items)).toContain("Nur planen");
  expect(hub.snapshot().plan).toBeNull();
}, 60_000);
test("der Server liefert Liste und Übersicht nur mit Schlüssel, fremde Dateien gar nicht", async () => {
  const { hub } = await setup();
  const ui = startUiServer(hub, { port: 0, key: "geheim" });
  stop = ui.stop;
  const get = (path: string, cookie = `plm_${ui.port}=geheim`) => fetch(`http://127.0.0.1:${ui.port}${path}`, { headers: { cookie } });
  expect((await get("/api/plans", "")).status).toBe(401);
  expect(await (await get("/api/plans")).json()).toMatchObject([{ file: "PLAN.md", tasks: 1 }]);
  expect(await (await get("/api/plan?file=PLAN.md")).json()).toMatchObject({ file: "PLAN.md", tasks: [{ id: "T01" }] });
  expect((await get("/api/plan?file=..%2FPLAN.md")).status).toBe(404);
}, 60_000);
```

**Schritt 2.** Verdrahten:
```text
core/agent/types.ts      AgentEventSink.onPlan?(event: PlanEvent): void
core/app/runtime.ts      services.runPlan gibt onEvent und aborted an runPlan; file wird vor dem Melden relativ zu cwd gemacht ("/"),
                         außerhalb von cwd bleibt der volle Pfad
client/web/state.ts      ClientMessage: { type: "start_plan"; file: string; digest: string; range?: string }
client/web/hub.ts        HubDeps.plans(): Promise<PlanSummary[]>, HubDeps.plan(file): Promise<PlanOverview>, HubDeps.runPlan(file, range?): Promise<void>
                         UiHub.plans(), UiHub.plan(file); events.onPlan → emit({ type: "plan", event })
client/web/server.ts     GET /api/plans, GET /api/plan?file=… (Fehler → 404 mit Text); UiBackend um plans und plan erweitern
```
Ablauf von `start_plan`: Ist der Agent beschäftigt, ablehnen. Sofort als beschäftigt merken, damit während des Lesens nichts anderes startet (wie `switching`). Im Modus `plan` ablehnen mit „Im Modus ‚Nur planen‘ wird kein Plan ausgeführt.“, Übersicht neu lesen, bei anderem `digest` ablehnen mit „Der Plan wurde geändert. Bitte noch einmal ansehen.“ Dann wie ein Auftrag laufen; im Verlauf steht `/plan <datei> <bereich>` als Eintrag des Nutzers. Die Modusprüfung gilt auch für `/plan` im Chat, nicht für das Terminal.

Beim Sitzungswechsel bleibt `plan` erhalten, `from` wird die Zahl der Einträge der neuen Sitzung. Bestehende Tests mit `HubDeps` oder `UiBackend` um die neuen Felder ergänzen.

**Schritt 3.** Prüfen und committen:
```bash
git add proletariallm/test/ui proletariallm/src/client/web proletariallm/src/core
git commit -m "feat(ui): Pläne ansehen und starten"
```

---

# T05 – Bereich „Pläne“

**Schritt 1.** Neue Datei `proletariallm/test/ui/plans.test.tsx`:
```tsx
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { PlanEvent } from "@/core/plan/events";
import type { PlanOverview } from "@/core/plan/overview";
import { applyEvent, emptyState, type UiState } from "@/client/web/state";
import { PlanDetail, PlanList } from "@/client/web/ui/Plans";
import { formatDuration, phaseLabel } from "@/client/web/ui/labels";

const plan: PlanOverview = {
  file: "PLAN.md", title: "Vorhaben", digest: "d", checks: ["bun test"], blocker: null, resume: null,
  tasks: [{ id: "T01", title: "Eins", files: ["a.ts"], committed: true }, { id: "T02", title: "Zwei", files: ["b.ts"], committed: false }]
};
const play = (...events: PlanEvent[]) => events.reduce<UiState>((s, event) => applyEvent(s, { type: "plan", event }), emptyState());
const detail = (state: UiState, over: Partial<PlanOverview> = {}) => renderToStaticMarkup(<PlanDetail plan={{ ...plan, ...over }} state={state} send={() => undefined} />);
const START: PlanEvent = { type: "start", file: "PLAN.md", tasks: [{ id: "T02", title: "Zwei" }], at: 0 };

test("Liste nennt Titel und Fortschritt", () => {
  const page = renderToStaticMarkup(<PlanList plans={[{ file: "PLAN.md", title: "Vorhaben", tasks: 2, committed: 1 }, { file: "B.md", title: "B", tasks: 1, committed: 1 }]} current="PLAN.md" onSelect={() => undefined} />);
  expect(page).toContain("1 von 2 erledigt");
  expect(page).toContain("fertig");
  expect(page).toContain('aria-current="true"');
  expect(renderToStaticMarkup(<PlanList plans={[]} current="" onSelect={() => undefined} />)).toContain("Keine Pläne");
});
test("vor dem Start: Aufgaben, Prüfbefehle und was mit Git passiert", () => {
  const page = detail(emptyState());
  for (const text of ["T01", "Eins", "bun test", "lokal committet, nichts wird gepusht", "Starten"]) expect(page).toContain(text);
});
test("ein Hindernis steht da und sperrt den Start, alles Erledigte auch", () => {
  const blocked = detail(emptyState(), { blocker: "Im Repo liegen nicht committete Änderungen" });
  expect(blocked).toContain("nicht committete Änderungen");
  expect(blocked).toMatch(/<button[^>]*disabled=""[^>]*>Starten/);
  expect(detail(emptyState(), { tasks: [plan.tasks[0]] })).not.toContain("Starten");
});
test("eine unterbrochene Aufgabe wird fortgesetzt", () => {
  expect(detail(emptyState(), { resume: "T02" })).toContain("Bei T02 fortsetzen");
});
test("im Lauf: Phase, Korrektur, Beanstandung und Anhalten", () => {
  const page = detail(play(START, { type: "problem", task: "T02", text: "Test rot", at: 1 }, { type: "phase", task: "T02", phase: "begutachten", attempt: 1, at: 2 }));
  for (const text of ["Prüfer liest", "Korrektur 1 von 2", "Test rot", "Anhalten"]) expect(page).toContain(text);
  expect(page).not.toContain("Starten");
});
test("nach dem Lauf stehen Dauer, Commit und Bericht da", () => {
  const page = detail(play(START, { type: "phase", task: "T02", phase: "umsetzen", attempt: 0, at: 0 }, { type: "done", task: "T02", commit: "abc1234", at: 372_000 }, { type: "end", file: "PLAN.md", outcome: "done", report: "Fertig: T02.", at: 372_001 }));
  for (const text of ["6 min", "abc1234", "Fertig: T02."]) expect(page).toContain(text);
});
test("ein anderer laufender Plan ändert diese Ansicht nicht", () => {
  const page = detail(play({ ...START, file: "ANDERER.md" }));
  expect(page).not.toContain("Anhalten");
  expect(page).toMatch(/<button[^>]*disabled=""[^>]*>Starten/);
});
test("Dauer und Phasen in Worten", () => {
  expect([formatDuration(42), formatDuration(372), formatDuration(7500)]).toEqual(["42 s", "6 min", "2 h 5 min"]);
  expect([phaseLabel("umsetzen"), phaseLabel("pruefen"), phaseLabel("begutachten")]).toEqual(["Wird umgesetzt", "Prüfbefehle laufen", "Prüfer liest"]);
});
```

**Schritt 2.** Neue Datei `src/client/web/ui/Plans.tsx`, dazu `formatDuration` und `phaseLabel` in `labels.ts`:
```text
PlanList({ plans: PlanSummary[]; current: string; onSelect(file: string): void })
PlanDetail({ plan: PlanOverview; state: UiState; send(message: ClientMessage): void })
Plans({ state; send; online })      lädt /api/plans und bei Auswahl /api/plan, neu nach jedem Ende eines Laufs und auf Knopf „Aktualisieren“
```
- Jede Aufgabe ist ein `<details>`, zugeklappt. Zeile: Zeichen, Kennung, Titel, rechts Dauer und Commit oder Phase. Der Stand steht auch als Text für Screenreader da. Aufgeklappt: Beanstandungen, dann die Arbeitsschritte (`planSteps`) mit dem vorhandenen `ToolStep`, sonst die Dateien der Aufgabe.
- Der Stand kommt aus dem Lauf, wenn `state.plan.file` dieser Plan ist, sonst aus `committed`.
- Von/Bis sind zwei `<select>` über die offenen Aufgaben, vorbelegt mit der ersten und letzten. `range` nur mitschicken, wenn nicht alle gewählt sind. Knopf: „Starten“ oder „Bei T02 fortsetzen“. Er ist gesperrt bei Hindernis, laufender Arbeit oder fehlender Verbindung.
- Eine Ablehnung des Starts (Hinweis `notice` mit `level: "error"`) muss in diesem Bereich sichtbar sein.
- `Plans` wählt beim Öffnen den laufenden Plan, sonst den neuesten. Läuft ein Plan außerhalb der Liste, steht er mit Kennung, Stand und Bericht trotzdem da.
- Lange Listen und Berichte rollen im Bereich, nicht die ganze Seite.

**Schritt 3.** Prüfen und committen:
```bash
git add proletariallm/test/ui/plans.test.tsx proletariallm/src/client/web/ui
git commit -m "feat(ui): Bereich Pläne"
```

---

# T06 – Einbinden

**Schritt 1.** Neue Datei `proletariallm/test/ui/plan-nav.test.tsx`:
```tsx
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Sidebar } from "@/client/web/ui/Sidebar";

const page = (plan?: { done: number; total: number }) => renderToStaticMarkup(
  <Sidebar view="plans" current="" sessions={[]} running={plan !== undefined} plan={plan} onView={() => undefined} send={() => undefined} />);

test("Pläne steht zwischen Agent und Einstellungen und ist als offen markiert", () => {
  const html = page();
  expect(html.indexOf("Agent")).toBeLessThan(html.indexOf("Pläne"));
  expect(html.indexOf("Pläne")).toBeLessThan(html.indexOf("Einstellungen"));
  expect(html).toMatch(/aria-current="page"[^>]*>(?:(?!<\/button>).)*Pläne/);
});
test("während eines Laufs steht der Fortschritt in der Navigation", () => {
  expect(page({ done: 2, total: 6 })).toContain("2/6");
  expect(page()).not.toContain("2/6");
});
```

**Schritt 2.** `View` um `"plans"` erweitern, `Sidebar` um `plan?: { done: number; total: number }`, Symbol `plan` in `Icon.tsx`. In `App.tsx` den Bereich anzeigen und in die Suche (`Strg+K`) aufnehmen: „Pläne“. Styles in `styles.css` im Stil von Stufe 1: eine Zeile je Aufgabe, feine Linien, Farbe nur für laufend, fertig und Fehler. Unter 720 px rutschen Dauer und Commit unter den Titel.

**Schritt 3.** Im Abschnitt „Pläne mit Subagenten abarbeiten“ von `proletariallm/README.md` zwei Sätze: Pläne lassen sich auch in der Oberfläche ansehen und starten, und „Starten“ gibt den ganzen Lauf samt Prüfbefehlen frei.

**Schritt 4.** Prüfen und committen:
```bash
git add proletariallm/test/ui/plan-nav.test.tsx proletariallm/src/client/web/ui proletariallm/README.md
git commit -m "feat(ui): Pläne in Navigation und Suche"
```

---

## Abnahme (macht Claude)
1. Volle Suite: nur die fünf bekannten Windows-Fehler sind erlaubt.
2. Im Browser mit echtem Modell, in einem Übungs-Repo mit einem Plan aus zwei kleinen Aufgaben: ansehen, starten, mitten in T01 neu laden, anhalten, fortsetzen, bis beide committet sind.
3. Offene Datei ins Repo legen: Hindernis steht da. Datei während der Ansicht ändern: Start wird abgelehnt.
4. Hell und dunkel, 1440, 1000 und 400 px.
5. Unabhängige Durchsicht, ein Korrekturdurchgang.

## Nachtrag: Programm als exe (T07, während der Umsetzung beauftragt)
`bun run build:exe` baut `proletariallm/dist/ProletariaLLM.exe` (nicht im Repo). Festlegungen:
- **Ein Prozess:** Die exe enthält Agent, Server und Oberfläche und startet Ollama, wenn es nicht läuft. Ollama und Modell selbst stecken nicht darin.
- **Fenster:** Chrome oder Edge ohne Adressleiste mit eigenem Profil unter `~/.proletaria/window`. Fehlen beide, öffnet sich der Standardbrowser.
- **Ordner:** übergeben (`ProletariaLLM.exe <ordner>`), sonst der zuletzt offene (`~/.proletaria/app.json`), sonst Auswahlfenster. Wechseln geht in der Navigation; Umgebungswerte des alten Projekts werden dabei entfernt.
- **Ende:** zehn Sekunden nachdem kein Fenster mehr verbunden ist. Laufende Arbeit wird angehalten, vorher warnt das Fenster.
- **Fremde Ordner:** `.env` und `bunfig.toml` lädt die exe nicht. Bringt ein Ordner Hooks, MCP-Server, Plugins, Umgebungswerte, gelockerte Rechte, einen anderen Modellserver oder einen gespeicherten Stand mit, fragt sie vor dem Öffnen; gemerkt in `~/.proletaria/trusted.json`, neue Arten fragen erneut.
- **Ein Programm je Ordner:** Sperre in `~/.proletaria/instances`; der zweite Start öffnet ein weiteres Fenster zum laufenden Programm. Gilt nur für die exe, nicht für `proletaria` im Terminal.
- **Plan-Merker:** enthält jetzt den Planpfad. Eine vor dieser Änderung unterbrochene Aufgabe wird deshalb nicht fortgesetzt, sondern als offene Änderung gemeldet.
