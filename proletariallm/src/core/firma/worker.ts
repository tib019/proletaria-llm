import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { complete } from "@/core/app/complete";
import { createAppRuntime, shutdownRuntime, type AppRuntime } from "@/core/app/runtime";
import { ensureTrust, UntrustedFolder } from "@/core/app/trust";
import type { AgentEventSink } from "@/core/agent/types";
import type { PlanEvent, PlanOutcome } from "@/core/plan/events";
import { parsePlan } from "@/core/plan/parse";
import { committedTasks } from "@/core/plan/runner";
import { bashTool } from "@/runtime/tools/core/bashTool";
import { runProcess } from "@/runtime/tools/core/util";
import { integrate, type Integrated } from "./integrate";
import { withLock } from "./lock";
import type { WorkerEvent, WorkOrder, WorkStep } from "./protocol";
import { MAX_NOTES_CHARS } from "./staff";
import { resetWorkspace } from "./workspace";

const SETUP_TIMEOUT_MS = 600_000;
const MAX_DIFF_CHARS = 8000;
const NOTES_SYSTEM = "Du führst das Notizbuch eines Software-Agenten. Antworte nur mit dem neuen, vollständigen Text des Notizbuchs, höchstens 1500 Zeichen, als Stichpunkte. " +
  "Nimm nur Tatsachen auf, die in Auftrag, Änderung, Einwänden oder altem Notizbuch belegt sind, keine Vermutungen. " +
  "Hinein gehört nur, was beim nächsten Auftrag im selben Projekt hilft: Aufbau, Stil, Befehle, Stolperfallen. " +
  "Nicht hinein gehören alles über diesen einen Auftrag, Kennungen, Commit-Nachrichten, Lob und Zugangsdaten. Behalte frühere Notizen, sofern sie nicht widerlegt sind.";

type Emit = (event: WorkerEvent) => void;

function sink(emit: Emit, onPlan: (event: PlanEvent) => void): AgentEventSink {
  const step = (s: WorkStep) => emit({ type: "step", step: s });
  const steps: AgentEventSink = {
    onText: (text) => step({ type: "text", text }),
    onReasoning: (text) => step({ type: "reasoning", text }),
    onToolProgress: ({ toolName, path, chars }) => step({ type: "tool_progress", name: toolName, path, chars }),
    onNotice: (text) => step({ type: "notice", text, level: "info" }),
    onToolStart: (name, input) => step({ type: "tool_start", name, input }),
    onToolEnd: (_name, result) => step({ type: "tool_end", status: result.status, output: result.content })
  };
  return {
    onNotice: steps.onNotice,
    onPlan,
    onAgentStart: (run) => {
      step({ type: "notice", text: `${run.agent} beginnt.`, level: "info" });
      // Hinweise eines Plan-Agenten kommen schon über den Hauptverlauf
      return { ...steps, onNotice: undefined, onEnd: (_status, error) => { if (error) step({ type: "notice", text: error, level: "error" }); } };
    }
  };
}

async function runSetup(runtime: AppRuntime, command: string, cwd: string, signal: AbortSignal): Promise<{ ok: boolean; output: string }> {
  runtime.eventSink.current?.onNotice?.(`Workspace einrichten: ${command}`);
  const result = await bashTool.execute({ command: `${command} 2>&1`, timeout: SETUP_TIMEOUT_MS }, {
    cwd, sessionId: "firma", permissionContext: runtime.appStore.getState().permissionContext, services: { ...runtime.services, shellCwd: undefined, signal }
  });
  return { ok: result.status === "completed", output: result.content };
}

async function setUp(runtime: AppRuntime, order: WorkOrder, signal: AbortSignal): Promise<void> {
  if (!order.einrichten) return;
  const result = await runSetup(runtime, order.einrichten, order.workspace, signal);
  // Was dabei geändert wurde (Lockfile), blockierte den Lauf oder landete im Zwischenstand.
  // Gefahrlos: Eingerichtet wird nur, solange der Ablauf nie begonnen hat.
  await resetWorkspace({ path: order.workspace });
  if (signal.aborted) throw new Error("Vom Nutzer angehalten.");
  if (!result.ok) throw new Error(`Der Workspace ließ sich nicht einrichten:\n${result.output.slice(-2000)}`);
}

/** Ein relativer Hook-Pfad (Husky) zeigte im Workspace auf Dateien, die der Agent ändern kann: aufs Hauptrepo umbiegen. */
async function pinHooks(order: WorkOrder): Promise<void> {
  const git = async (cwd: string, ...args: string[]) => (await runProcess("git", ["-C", cwd, ...args])).stdout.trim();
  const hooks = await git(order.workspace, "config", "--path", "core.hooksPath");
  if (!hooks || isAbsolute(hooks)) return;
  const n = Number(process.env.GIT_CONFIG_COUNT) || 0;
  process.env[`GIT_CONFIG_KEY_${n}`] = "core.hooksPath";
  process.env[`GIT_CONFIG_VALUE_${n}`] = resolve(await git(order.projekt, "rev-parse", "--show-toplevel"), hooks);
  process.env.GIT_CONFIG_COUNT = String(n + 1);
}

/** Jeder Prüfbefehl wartet, bis kein anderer Prozess prüft: run_checks, Abschlussprüfung und Einholen. */
function checkOneByOne(runtime: AppRuntime, sperre: string, signal: AbortSignal): void {
  const run = runtime.services.runCheck!;
  // Ein Abbruch beim Warten zählt wie ein abgebrochener Befehl; so hält der Ablauf ordentlich an
  runtime.services.runCheck = (command, cwd) => withLock(sperre, () => run(command, cwd), signal)
    .catch((error) => { if (signal.aborted) return { ok: false, output: "Vom Nutzer angehalten." }; throw error; });
}

/** Was der Lauf wirklich geändert hat; ohne das rät das Modell. Leer, wenn git scheitert. */
async function changes(workspace: string, before: string): Promise<string> {
  if (!before) return "";
  const r = await runProcess("git", ["-C", workspace, "diff", "--no-ext-diff", before, "HEAD"], { timeoutMs: 120_000 });
  if (r.code !== 0) return "";
  const diff = r.stdout.trim();
  return diff.length > MAX_DIFF_CHARS ? `${diff.slice(0, MAX_DIFF_CHARS)}\n… (gekürzt)` : diff;
}

async function notes(runtime: AppRuntime, order: WorkOrder, diff: string, course: string[], report: string, signal: AbortSignal): Promise<string> {
  const plan = await readFile(order.plan, "utf8");
  const text = await complete(runtime, NOTES_SYSTEM, `Bisheriges Notizbuch:\n${order.notizen || "(leer)"}\n\nAuftrag:\n${plan.slice(0, 4000)}\n\n${diff ? `Änderung:\n${diff}\n\n` : ""}Einwände unterwegs:\n${course.join("\n\n").slice(0, 4000) || "keine"}\n\nErgebnis:\n${report.slice(0, 1500)}`, signal);
  return text.trim().slice(0, MAX_NOTES_CHARS);
}

/** Wartet auf die Freigabe des Hauptprozesses. false: vorher angehalten. Ohne go kommt nie eine. */
function released(go: Promise<void> | undefined, signal: AbortSignal): Promise<boolean> {
  return new Promise((done) => {
    if (signal.aborted) return done(false);
    signal.addEventListener("abort", () => done(false), { once: true });
    void go?.then(() => done(!signal.aborted));
  });
}

/** Die gemeinsamen Prüfbefehle und die jeder Aufgabe dieses Laufs, die nach dem Zusammenführen im Ordner liegt. */
async function checksAfterMerge(order: WorkOrder, sammelzweig: string): Promise<string[]> {
  const plan = parsePlan(await readFile(order.plan, "utf8"));
  const mine = await committedTasks(order.workspace);
  const theirs = await committedTasks(order.workspace, sammelzweig);
  // Was schon vorher im Projekt stand, gehört nicht dazu
  const ours = plan.tasks.filter((t) => (!order.teile || order.teile.includes(t.id)) && (mine(t) || theirs(t)));
  return [...new Set([...plan.checks, ...ours.flatMap((t) => t.checks)])];
}

/** Ein Auftrag von Anfang bis Ende. Wirft nicht: Jeder Ausgang kommt als „ende“. */
export async function runWorkOrder(order: WorkOrder, emit: Emit, signal: AbortSignal, go?: Promise<void>): Promise<void> {
  let runtime: AppRuntime | undefined;
  let outcome = "failed" as PlanOutcome;
  let report = "";
  const problems: string[] = [];
  try {
    const home = order.home ?? join(homedir(), ".proletaria");
    if (!(await ensureTrust(order.projekt, async () => false, join(home, "trusted.json")))) throw new UntrustedFolder();
    runtime = await createAppRuntime(order.projekt, { detached: true, ...(order.home ? { home } : {}) });
    emit({ type: "model", model: runtime.appStore.getState().config.model });
    runtime.services.signal = signal;
    runtime.eventSink.current = sink(emit, (event) => {
      if (event.type === "problem") problems.push(event.text);
      if (event.type === "end") outcome = event.outcome;
      emit({ type: "plan", event });
    });
    if (order.sperre) checkOneByOne(runtime, order.sperre, signal);
    await setUp(runtime, order, signal);
    await pinHooks(order);
    const before = (await runProcess("git", ["-C", order.workspace, "rev-parse", "HEAD"])).stdout.trim();
    report = (await runtime.services.runPlan!({ planPath: order.plan, cwd: order.workspace, range: order.aufgabe, extra: { umsetzer: order.umsetzer, pruefer: order.pruefer } })).report;
    // Vor dem Einholen: Danach stünde auch die Arbeit der anderen darin
    const diff = outcome === "stopped" ? "" : await changes(order.workspace, before);
    let joined: Integrated | undefined;
    if (order.sammelzweig && outcome === "done") {
      emit({ type: "bereit" });
      const command = order.einrichtenNachMerge;
      const again = command ? () => runSetup(runtime!, command, order.workspace, signal) : undefined;
      if (await released(go, signal)) joined = await integrate({ workspace: order.workspace, sammelzweig: order.sammelzweig, checks: await checksAfterMerge(order, order.sammelzweig), run: runtime.services.runCheck!, setUp: again });
      // Ein abgebrochener Prüfbefehl sieht aus wie ein roter Test, ist aber keiner
      if (!joined || signal.aborted) { outcome = "stopped"; report = "Vom Nutzer angehalten."; }
      else {
        emit({ type: "eingeholt", ...joined });
        if (!joined.ok) { outcome = "failed"; report = joined.text; }
      }
    }
    if (outcome !== "stopped" && joined?.ok !== false) {
      // Ohne neue Notizen gilt der Auftrag trotzdem
      const text = await notes(runtime, order, diff, problems, report, signal).catch(() => "");
      if (text) emit({ type: "notizen", text });
    }
  } catch (error) {
    outcome = signal.aborted ? "stopped" : "failed";
    report = error instanceof Error ? error.message : String(error);
  }
  if (runtime) await shutdownRuntime(runtime).catch(() => undefined);
  emit({ type: "ende", outcome, report });
}

/** Einstieg des eigenen Prozesses. Endet der Hauptprozess, schließt sich die Eingabe, und der Auftrag hält an. */
export async function workerMain(file: string): Promise<void> {
  const controller = new AbortController();
  let release: () => void = () => undefined;
  const go = new Promise<void>((done) => { release = done; });
  let rest = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (text: string) => {
    const lines = (rest + text).split("\n");
    rest = lines.pop()!;
    for (const line of lines) {
      if (line.trim() === "stop") controller.abort();
      if (line.trim() === "weiter") release();
    }
  });
  for (const event of ["end", "close", "error"] as const) process.stdin.on(event, () => controller.abort());
  // Auf der Standardausgabe stehen nur Ereignisse
  console.log = console.info = console.error;
  const order = JSON.parse(await readFile(file, "utf8")) as WorkOrder;
  await runWorkOrder(order, (event) => { process.stdout.write(`${JSON.stringify(event)}\n`); }, controller.signal, go);
  await new Promise<void>((done) => { process.stdout.write("", () => done()); });
}
