import type { PlanEvent, PlanOutcome, PlanPhase } from "@/core/plan/events";
import type { ImageRef, PermissionMode } from "@/shared/types";

export type ToolStatus = "running" | "completed" | "failed" | "blocked";
export interface FileEdit { path: string; before: string; after: string }
export interface UiTodo { content: string; status: "pending" | "in_progress" | "completed" }

/** Ein Bild auf dem Weg zum Agenten; data ist base64 ohne Vorspann */
export interface UiUpload { name: string; type: "image/png" | "image/jpeg"; data: string }

export type UiItem =
  | { id: string; kind: "user"; text: string; images?: ImageRef[] }
  | { id: string; kind: "assistant" | "thinking"; text: string }
  | { id: string; kind: "notice"; text: string; level: "info" | "error" }
  | { id: string; kind: "tool"; name: string; summary: string; status: ToolStatus; output: string; edits: FileEdit[] };

export type UiQuestion =
  | { id: string; kind: "permission"; toolName: string; detail: string; reason: string; canAlways: boolean }
  | { id: string; kind: "question"; text: string; options: string[] };

export interface UiStatus {
  cwd: string;
  sessionId: string;
  model: string;
  mode: PermissionMode;
  reasoning: "on" | "off" | null;
  /** Füllung des Kontextfensters in Prozent, null vor der ersten Antwort */
  contextPercent: number | null;
}

export interface UiPlanTask {
  id: string;
  title: string;
  status: "open" | "running" | PlanOutcome;
  phase: PlanPhase | null;
  attempt: number;
  problems: string[];
  startedAt: number | null;
  seconds: number | null;
  commit: string | null;
}
/** Der laufende oder zuletzt beendete Plan */
export interface UiPlanRun {
  file: string;
  running: boolean;
  outcome: PlanOutcome | null;
  report: string;
  tasks: UiPlanTask[];
  /** Zahl der Einträge im Verlauf beim Start; ältere Schritte gehören nicht zu diesem Lauf */
  from: number;
}

export const MIN_ANALYSIS_CHARS = 20;
/** Grenze von anti-ki (MAX_TEXT_CHARS) */
export const MAX_ANALYSIS_CHARS = 8000;

export interface UiArticle { text: string; url: string; source: string; timestamp: string | null }
/** claimed: Quellen, die das Modell nennt; niemand hat sie geprüft */
export interface UiCounter { text: string; facts: string[]; claimed: string[]; archive: UiArticle[] }
export interface UiNarrative { label: string; confidence: number | null; evidence: string; counter: UiCounter | null }

export interface UiAnalysis {
  text: string;
  running: boolean;
  startedAt: number;
  phase: "narrative" | "gegennarrative" | null;
  outcome: "done" | "stopped" | "failed" | null;
  error: string;
  /** Antwort des Modells, wenn sie sich nicht lesen ließ */
  raw: string;
  narratives: UiNarrative[];
  frames: string[];
  topics: string[];
  redFlags: string[];
  sentiment: string;
}

export interface UiState {
  items: UiItem[];
  running: boolean;
  question: UiQuestion | null;
  todos: UiTodo[];
  status: UiStatus;
  plan: UiPlanRun | null;
  analysis: UiAnalysis | null;
}

export type UiEvent =
  | { type: "reset"; state: UiState }
  | { type: "user"; text: string; images?: ImageRef[] }
  | { type: "text"; text: string }
  | { type: "reasoning"; text: string }
  | { type: "notice"; text: string; level: "info" | "error" }
  | { type: "tool_start"; name: string; input: Record<string, unknown> }
  | { type: "tool_end"; status: Exclude<ToolStatus, "running">; output: string }
  | { type: "question"; question: UiQuestion | null }
  | { type: "todos"; todos: UiTodo[] }
  | { type: "plan"; event: PlanEvent }
  | { type: "analysis"; analysis: UiAnalysis }
  /** abgelehnter Auftrag, kommt zurück ins Eingabefeld */
  | { type: "returned"; text: string; images?: UiUpload[] }
  | { type: "status"; status: UiStatus }
  | { type: "turn_start" }
  | { type: "turn_end" };

export type ClientMessage =
  | { type: "send"; text: string; images?: UiUpload[] }
  | { type: "stop" }
  | { type: "answer"; id: string; value: string }
  /** nur im Programm: anderes Projekt öffnen */
  | { type: "choose_folder" }
  | { type: "new_session" }
  | { type: "open_session"; id: string }
  /** digest: gestartet wird nur, was der Nutzer angesehen hat */
  | { type: "start_plan"; file: string; digest: string; range?: string }
  | { type: "analyze"; text: string; counter: boolean }
  /** Neo4j von anti-ki läuft in Docker */
  | { type: "start_database" }
  | { type: "set_mode"; mode: PermissionMode }
  | { type: "set_reasoning"; value: "on" | "off" };

export interface SessionSummary { id: string; title: string; updatedAt: string; messages: number }
export interface UiEntry { name: string; detail: string; error?: boolean }
export interface UiInfo {
  skills: UiEntry[];
  commands: UiEntry[];
  agents: UiEntry[];
  tools: UiEntry[];
  plugins: UiEntry[];
  mcp: UiEntry[];
  hooks: number;
  guard: boolean;
  /** Der Projektordner lässt sich im Fenster wechseln */
  folders?: boolean;
  /** Kann das Modell Bilder sehen? Fehlt, wenn der Server es nicht verrät */
  vision?: boolean;
}

const MAX_SUMMARY = 120;
const MAX_OUTPUT = 20_000;
/** Ausgaben fertiger Aufgaben; ein langer Lauf hat Hunderte Schritte */
const MAX_DONE_OUTPUT = 1000;

const EMPTY_STATUS: UiStatus = { cwd: "", sessionId: "", model: "", mode: "default", reasoning: null, contextPercent: null };

export function emptyState(status: UiStatus = EMPTY_STATUS): UiState {
  return { items: [], running: false, question: null, todos: [], status, plan: null, analysis: null };
}

/** Das Wichtigste eines Werkzeugaufrufs in einer Zeile. */
export function summarize(input: Record<string, unknown>): string {
  if (Array.isArray(input.todos)) return `${input.todos.filter((todo) => todo?.status === "completed").length} von ${input.todos.length} erledigt`;
  const main = [input.command, input.file_path, input.pattern, input.url, input.query, input.description, input.skill].find((v) => typeof v === "string");
  const text = typeof main === "string" ? main : Object.keys(input).length ? JSON.stringify(input) : "";
  return text.length > MAX_SUMMARY ? `${text.slice(0, MAX_SUMMARY - 1)}…` : text;
}

const str = (value: unknown) => (typeof value === "string" ? value : "");

function editsOf(name: string, input: Record<string, unknown>): FileEdit[] {
  const tool = name.split(": ").at(-1);
  const path = str(input.file_path);
  if (tool === "write") return [{ path, before: "", after: str(input.content) }];
  const changes = tool === "edit" ? [input] : tool === "multi_edit" && Array.isArray(input.edits) ? (input.edits as Array<Record<string, unknown>>) : [];
  return changes.map((change) => ({ path, before: str(change?.old_string), after: str(change?.new_string) }));
}

const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}\n[gekürzt]` : text);

type ToolItem = Extract<UiItem, { kind: "tool" }>;
const isStep = (item: UiItem, task: string): item is ToolItem => item.kind === "tool" && item.name.startsWith(`${task} `);

/** Arbeitsschritte einer Aufgabe im aktuellen Plan-Lauf. */
export function planSteps(state: UiState, task: string): ToolItem[] {
  return state.items.slice(state.plan?.from ?? 0).filter((item) => isStep(item, task));
}

const secondsSince = (task: UiPlanTask, at: number) => (task.startedAt === null ? null : Math.round((at - task.startedAt) / 1000));

function applyPlan(state: UiState, event: PlanEvent): UiState {
  if (event.type === "start") {
    const tasks = event.tasks.map(({ id, title }): UiPlanTask => ({ id, title, status: "open", phase: null, attempt: 0, problems: [], startedAt: null, seconds: null, commit: null }));
    return { ...state, plan: { file: event.file, running: true, outcome: null, report: "", tasks, from: state.items.length } };
  }
  const run = state.plan;
  if (event.type === "end") {
    const { file, outcome, report } = event;
    // Schon vor dem Start abgelehnt: der alte Lauf hat damit nichts zu tun
    if (!run?.running) return { ...state, plan: { file, running: false, outcome, report, tasks: [], from: state.items.length } };
    const tasks = run.tasks.map((t) => (t.status === "running" ? { ...t, status: outcome, phase: null, seconds: secondsSince(t, event.at) } : t));
    return { ...state, plan: { ...run, running: false, outcome, report, tasks } };
  }
  if (!run) return state;
  const change = (update: (task: UiPlanTask) => UiPlanTask): UiPlanRun => ({ ...run, tasks: run.tasks.map((t) => (t.id === event.task ? update(t) : t)) });
  switch (event.type) {
    case "phase": return { ...state, plan: change((t) => ({ ...t, status: "running", phase: event.phase, attempt: event.attempt, startedAt: t.startedAt ?? event.at })) };
    case "problem": return { ...state, plan: change((t) => ({ ...t, problems: [...t.problems, event.text] })) };
    case "done": return {
      ...state,
      plan: change((t) => ({ ...t, status: "done", phase: null, commit: event.commit, seconds: secondsSince(t, event.at) })),
      items: state.items.map((item, i) => (i >= run.from && isStep(item, event.task) ? { ...item, output: cut(item.output, MAX_DONE_OUTPUT) } : item))
    };
  }
}

/** Server und Browser rechnen mit derselben Funktion, deshalb zeigen alle Fenster immer dasselbe. */
export function applyEvent(state: UiState, event: UiEvent): UiState {
  const { items } = state;
  const id = String(Number(items.at(-1)?.id ?? 0) + 1);
  const add = (item: UiItem): UiState => ({ ...state, items: [...items, item] });
  const grow = (kind: "assistant" | "thinking", text: string): UiState => {
    const last = items.at(-1);
    return last?.kind === kind ? { ...state, items: [...items.slice(0, -1), { ...last, text: last.text + text }] } : add({ id, kind, text });
  };

  switch (event.type) {
    case "reset": return event.state;
    case "user": return add({ id, kind: "user", text: event.text, ...(event.images?.length ? { images: event.images } : {}) });
    case "text": return grow("assistant", event.text);
    case "reasoning": return grow("thinking", event.text);
    case "notice": return add({ id, kind: "notice", text: event.text, level: event.level });
    case "tool_start": return add({ id, kind: "tool", name: event.name, summary: summarize(event.input), status: "running", output: "", edits: editsOf(event.name, event.input) });
    case "tool_end": {
      // Werkzeuge laufen nacheinander; Schritte eines Subagenten enden vor dem Aufruf, der ihn gestartet hat
      const index = items.findLastIndex((item) => item.kind === "tool" && item.status === "running");
      if (index < 0) return state;
      const { status } = event;
      const output = cut(event.output, MAX_OUTPUT);
      return { ...state, items: items.map((item, i) => (i === index && item.kind === "tool" ? { ...item, status, output } : item)) };
    }
    case "question": return { ...state, question: event.question };
    case "returned": return state;
    case "todos": return { ...state, todos: event.todos };
    case "plan": return applyPlan(state, event.event);
    case "analysis": return { ...state, analysis: event.analysis };
    case "status": return { ...state, status: event.status };
    case "turn_start": return { ...state, running: true };
    case "turn_end": return {
      ...state, running: false, question: null,
      // Meldet der Plan kein Ende, soll er nicht für immer als laufend dastehen
      plan: state.plan?.running
        ? { ...state.plan, running: false, outcome: "failed", report: "Der Lauf wurde unerwartet beendet.", tasks: state.plan.tasks.map((t) => (t.status === "running" ? { ...t, status: "failed" as const, phase: null } : t)) }
        : state.plan,
      items: items.map((item) => (item.kind === "tool" && item.status === "running" ? { ...item, status: "failed" as const } : item))
    };
  }
}
