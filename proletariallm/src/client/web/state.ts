import type { PlanEvent, PlanOutcome, PlanPhase } from "@/core/plan/events";
import type { DesignStyle } from "@/core/design/style";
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

/** Ein Aufruf, den das Modell gerade schreibt */
export interface UiWriting { name: string; path?: string; chars: number }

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

export type JobStatus = "running" | "done" | "failed" | "stopped";
/** Etwas, das neben dem Hauptverlauf läuft: ein Subagent oder ein Befehl im Hintergrund */
export interface UiJob {
  id: string;
  kind: "agent" | "shell";
  title: string;
  /** Art des Agenten; bei Befehlen leer */
  agent: string;
  model: string;
  /** Auftrag des Agenten oder der ganze Befehl */
  prompt: string;
  status: JobStatus;
  startedAt: number;
  endedAt: number | null;
  /** Verlauf des Agenten */
  items: UiItem[];
  writing?: UiWriting;
  /** Ausgabe des Befehls, nur das Ende */
  output: string;
  /** Schritte stehen auch im Hauptverlauf */
  planned: boolean;
  stoppable: boolean;
}
/** Was im Verlauf eines Agenten passieren kann */
export type JobStep = Extract<UiEvent, { type: "text" | "reasoning" | "tool_progress" | "notice" | "tool_start" | "tool_end" }>;

export type UiDesignKind = "webseite" | "app" | "canvas" | "logo";
/** Der offene Entwurf im Bereich Design */
export interface UiDesign {
  name: string;
  title: string;
  kind: UiDesignKind;
  /** nur bei canvas */
  size?: { width: number; height: number };
  /** eigenes Gespräch, getrennt von der Sitzung */
  items: UiItem[];
  writing?: UiWriting;
  running: boolean;
  versions: number[];
  /** steigt bei jeder Änderung der Datei, daran lädt die Vorschau neu */
  revision: number;
  /** gibt es Handgriffe zum Zurücknehmen oder Wiederholen? */
  history: DesignHistory;
  /** Richtungen zur Wahl. coming: was noch entsteht, die erste gerade jetzt */
  variants?: { ready: Array<{ version: number; title: string }>; coming: string[] };
  /** Farben des eigenen Stils */
  colors?: string[];
}
export type UiDesignStyle = DesignStyle;
export interface DesignHistory { undo: boolean; redo: boolean }
export interface DesignEntry { name: string; title: string; kind: UiDesignKind; purpose: string; updatedAt: string; versions: number }

export interface UiState {
  items: UiItem[];
  writing?: UiWriting;
  running: boolean;
  question: UiQuestion | null;
  todos: UiTodo[];
  status: UiStatus;
  plan: UiPlanRun | null;
  analysis: UiAnalysis | null;
  jobs: UiJob[];
  design: UiDesign | null;
}

export type UiEvent =
  | { type: "reset"; state: UiState }
  | { type: "user"; text: string; images?: ImageRef[] }
  | { type: "text"; text: string }
  | { type: "reasoning"; text: string }
  | { type: "tool_progress"; name: string; path?: string; chars: number }
  | { type: "notice"; text: string; level: "info" | "error" }
  | { type: "tool_start"; name: string; input: Record<string, unknown> }
  | { type: "tool_end"; status: Exclude<ToolStatus, "running">; output: string }
  | { type: "question"; question: UiQuestion | null }
  | { type: "todos"; todos: UiTodo[] }
  | { type: "plan"; event: PlanEvent }
  | { type: "analysis"; analysis: UiAnalysis }
  /** abgelehnter Auftrag, kommt zurück ins Eingabefeld */
  | { type: "returned"; text: string; images?: UiUpload[] }
  | { type: "job"; job: UiJob }
  | { type: "job_step"; id: string; step: JobStep }
  | { type: "job_end"; id: string; status: Exclude<JobStatus, "running">; at: number }
  | { type: "design"; design: UiDesign | null }
  | { type: "design_step"; step: JobStep | Extract<UiEvent, { type: "user" }> }
  | { type: "design_changed"; versions: number[]; revision: number; history: DesignHistory }
  /** abgelehnt; text und images kommen zurück ins Eingabefeld des Entwurfs */
  | { type: "design_refused"; message: string; text?: string; images?: UiUpload[] }
  | { type: "status"; status: UiStatus }
  /** Chat umbenannt oder gelöscht: Liste neu laden */
  | { type: "sessions_changed" }
  | { type: "turn_start" }
  | { type: "turn_end" };

export type ClientMessage =
  | { type: "send"; text: string; images?: UiUpload[] }
  | { type: "stop" }
  /** hält einen Subagenten oder Hintergrundbefehl an, der Rest läuft weiter */
  | { type: "stop_job"; id: string }
  | { type: "answer"; id: string; value: string }
  /** nur im Programm: anderes Projekt öffnen */
  | { type: "choose_folder" }
  | { type: "new_session" }
  /** folder: Projekt des Chats, wenn es nicht das offene ist; nur im Programm */
  | { type: "open_session"; id: string; folder?: string }
  | { type: "rename_session"; id: string; title: string; folder?: string }
  | { type: "delete_session"; id: string; folder?: string }
  | { type: "open_project"; folder: string }
  /** digest: gestartet wird nur, was der Nutzer angesehen hat */
  | { type: "start_plan"; file: string; digest: string; range?: string }
  | { type: "analyze"; text: string; counter: boolean }
  /** blank: ohne Modell mit leerer Fläche beginnen, nur bei canvas */
  | { type: "design_create"; title: string; kind: UiDesignKind; purpose: string; audience: string; tone: string; size?: { width: number; height: number }; blank?: boolean; variants?: 1 | 3; /** false: nach dem ersten Entwurf nicht selbst ansehen */ check?: boolean; /** false: ohne den Stil des Ordners */ style?: boolean; images?: UiUpload[] }
  | { type: "design_open"; name: string }
  | { type: "design_close" }
  /** selected: Kennung des gewählten Elements */
  | { type: "design_send"; name: string; text: string; selected?: string; images?: UiUpload[] }
  | { type: "design_style"; style: UiDesignStyle | null }
  | { type: "design_pick"; name: string; version: number }
  | { type: "design_restore"; name: string; version: number }
  /** op kommt aus dem Rahmen mit fremdem Code und wird erst im Hub geprüft */
  | { type: "design_edit_by_hand"; name: string; op: unknown }
  | { type: "design_picture"; name: string; image: UiUpload; selected?: string }
  | { type: "design_step_by_hand"; name: string; direction: "undo" | "redo" }
  /** Neo4j von anti-ki läuft in Docker */
  | { type: "start_database" }
  | { type: "set_mode"; mode: PermissionMode }
  | { type: "set_reasoning"; value: "on" | "off" };

/** Pfade, die das Eingabefeld unter den Auftrag setzt */
export const ATTACHED = /(^|\n\n)Angehängt:(\n- (Datei|Ordner): [^\n]+)+$/;

export interface SessionSummary { id: string; title: string; updatedAt: string; messages: number; /** Git-Branch beim letzten Auftrag */ branch?: string }
/** Ein bekannter Projektordner mit seinen Chats; branch: der gerade ausgecheckte */
export interface ProjectSummary { folder: string; branch?: string; sessions: SessionSummary[] }
export interface IssueList { repo: string; issues: Array<{ number: number; title: string }> }
/** Ein Programm, das eine Erweiterung selbst startet: Hook oder MCP-Server */
export interface ExtensionProgram { what: string; command: string }
/** Was in einem Upload steckt, bevor irgendetwas installiert ist */
export interface ExtensionPreview {
  /** Kennung des Uploads, einmal verwendbar */
  token: string;
  kind: "plugin" | "skill";
  /** Name des Plugins oder die Namen der Skills */
  names: string[];
  description: string;
  skills: string[];
  commands: string[];
  agents: string[];
  programs: ExtensionProgram[];
  /** ersetzt eine frühere eigene Installation */
  replaces: boolean;
}
/** programs: Hooks und MCP-Server erlaubt */
export interface InstalledExtension { kind: "plugin" | "skill"; name: string; programs: boolean }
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
  /** Selbst hochgeladene Erweiterungen; nur sie lassen sich entfernen */
  installed?: InstalledExtension[];
  /** Der Ordner hat ein Repo auf GitHub */
  github?: boolean;
  /** Bereich Firma, nur im Programm. hinweis: warum er gerade nicht geht */
  firma?: { hinweis?: string };
  /** Der Projektordner lässt sich im Fenster wechseln */
  folders?: boolean;
  /** Kann das Modell Bilder sehen? Fehlt, wenn der Server es nicht verrät */
  vision?: boolean;
}

const MAX_SUMMARY = 120;
const MAX_OUTPUT = 20_000;
/** Ausgaben fertiger Aufgaben; ein langer Lauf hat Hunderte Schritte */
const MAX_DONE_OUTPUT = 1000;
const MAX_JOBS = 30;

const EMPTY_STATUS: UiStatus = { cwd: "", sessionId: "", model: "", mode: "default", reasoning: null, contextPercent: null };

export function emptyState(status: UiStatus = EMPTY_STATUS): UiState {
  return { items: [], running: false, question: null, todos: [], status, plan: null, analysis: null, jobs: [], design: null };
}

/** Das Wichtigste eines Werkzeugaufrufs in einer Zeile. */
export function summarize(input: Record<string, unknown>): string {
  if (Array.isArray(input.todos)) return `${input.todos.filter((todo) => todo?.status === "completed").length} von ${input.todos.length} erledigt`;
  const main = [input.command, input.file_path, input.pattern, input.url, input.query, input.description, input.skill].find((v) => typeof v === "string");
  const text = typeof main === "string" ? main : Object.keys(input).length ? JSON.stringify(input) : "";
  return text.length > MAX_SUMMARY ? `${text.slice(0, MAX_SUMMARY - 1)}…` : text;
}

const designSummary = ({ edits }: Record<string, unknown>) => (Array.isArray(edits) ? `${edits.length} ${edits.length === 1 ? "Änderung" : "Änderungen"}` : "");

const str = (value: unknown) => (typeof value === "string" ? value : "");

const DESIGN_FILE = "entwurf.html";

function editsOf(name: string, input: Record<string, unknown>): FileEdit[] {
  const tool = name.split(": ").at(-1);
  const path = str(input.file_path);
  if (tool === "write") return [{ path, before: "", after: str(input.content) }];
  if (tool === "design_write") return [{ path: DESIGN_FILE, before: "", after: str(input.html) }];
  if (tool === "design_edit") return Array.isArray(input.edits) ? (input.edits as Array<Record<string, unknown>>).map((edit) => ({ path: DESIGN_FILE, before: str(edit?.old_string), after: str(edit?.new_string) })) : [];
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

/** Laufende bleiben immer, von den fertigen die neuesten. */
function limitJobs(jobs: UiJob[]): UiJob[] {
  let extra = jobs.length - MAX_JOBS;
  return extra <= 0 ? jobs : jobs.filter((job) => job.status === "running" || extra-- <= 0);
}

function endJob(job: UiJob, status: Exclude<JobStatus, "running">, at: number): UiJob {
  const items = job.items.map((item) => (item.kind !== "tool" ? item
    : { ...item, output: cut(item.output, MAX_DONE_OUTPUT), status: item.status === "running" ? "failed" as const : item.status }));
  return { ...job, items, writing: undefined, status, endedAt: at };
}

/** Ein Schritt ohne Ende soll nicht für immer als laufend dastehen. */
const endSteps = (items: UiItem[]) => items.map((item) => (item.kind === "tool" && item.status === "running" ? { ...item, status: "failed" as const } : item));

/** Alle Werkzeugschritte, jeder einmal: Subagenten haben einen eigenen Verlauf. */
export function allSteps(state: UiState): ToolItem[] {
  return [...state.items, ...state.jobs.flatMap((job) => (job.planned ? [] : job.items))].filter((item) => item.kind === "tool");
}

/** Der Schritt, der gerade auf etwas wartet; läuft ein Subagent, ist es seiner. */
export function runningStep(state: UiState): ToolItem | undefined {
  const running = (items: UiItem[]) => items.findLast((item): item is ToolItem => item.kind === "tool" && item.status === "running");
  return state.jobs.filter((job) => job.kind === "agent" && job.status === "running").map((job) => running(job.items)).findLast(Boolean) ?? running(state.items);
}

/** Server und Browser rechnen mit derselben Funktion, deshalb zeigen alle Fenster immer dasselbe. */
export function applyEvent(state: UiState, event: UiEvent): UiState {
  const { items } = state;
  const id = String(Number(items.at(-1)?.id ?? 0) + 1);
  const add = (item: UiItem): UiState => ({ ...state, writing: undefined, items: [...items, item] });
  const grow = (kind: "assistant" | "thinking", text: string): UiState => {
    const last = items.at(-1);
    return last?.kind === kind ? { ...state, writing: undefined, items: [...items.slice(0, -1), { ...last, text: last.text + text }] } : add({ id, kind, text });
  };
  /** Ein Schritt im eigenen Verlauf eines Agenten oder Entwurfs */
  const within = <T extends { items: UiItem[]; writing?: UiWriting }>(owner: T, step: UiEvent): T => {
    const next = applyEvent({ ...state, items: owner.items, writing: owner.writing }, step);
    return { ...owner, items: next.items, writing: next.writing };
  };

  switch (event.type) {
    case "reset": return event.state;
    case "user": return add({ id, kind: "user", text: event.text, ...(event.images?.length ? { images: event.images } : {}) });
    case "text": return grow("assistant", event.text);
    case "reasoning": return grow("thinking", event.text);
    case "tool_progress": return { ...state, writing: { name: event.name, path: event.path, chars: event.chars } };
    case "notice": return add({ id, kind: "notice", text: event.text, level: event.level });
    case "tool_start": return add({ id, kind: "tool", name: event.name, summary: event.name.startsWith("design_") ? designSummary(event.input) : summarize(event.input), status: "running", output: "", edits: editsOf(event.name, event.input) });
    case "tool_end": {
      // Werkzeuge laufen nacheinander; Schritte eines Subagenten enden vor dem Aufruf, der ihn gestartet hat
      const index = items.findLastIndex((item) => item.kind === "tool" && item.status === "running");
      if (index < 0) return state;
      const { status } = event;
      const output = cut(event.output, MAX_OUTPUT);
      return { ...state, items: items.map((item, i) => (i === index && item.kind === "tool" ? { ...item, status, output } : item)) };
    }
    case "question": return { ...state, question: event.question };
    case "returned":
    case "sessions_changed": return state;
    case "todos": return { ...state, todos: event.todos };
    case "plan": return applyPlan(state, event.event);
    case "analysis": return { ...state, analysis: event.analysis };
    case "job": {
      const known = state.jobs.some((job) => job.id === event.job.id);
      return { ...state, jobs: known ? state.jobs.map((job) => (job.id === event.job.id ? event.job : job)) : limitJobs([...state.jobs, event.job]) };
    }
    case "job_step": return { ...state, jobs: state.jobs.map((job) => (job.id === event.id ? within(job, event.step) : job)) };
    case "job_end": return { ...state, jobs: state.jobs.map((job) => (job.id === event.id ? endJob(job, event.status, event.at) : job)) };
    case "design": return { ...state, design: event.design };
    case "design_step": return state.design ? { ...state, design: within(state.design, event.step) } : state;
    case "design_changed": return state.design ? { ...state, design: { ...state.design, versions: event.versions, revision: event.revision, history: event.history } } : state;
    case "design_refused": return state;
    case "status": return { ...state, status: event.status };
    case "turn_start": return { ...state, running: true, writing: undefined };
    case "turn_end": return {
      ...state, running: false, question: null, writing: undefined,
      // Meldet der Plan kein Ende, soll er nicht für immer als laufend dastehen
      plan: state.plan?.running
        ? { ...state.plan, running: false, outcome: "failed", report: "Der Lauf wurde unerwartet beendet.", tasks: state.plan.tasks.map((t) => (t.status === "running" ? { ...t, status: "failed" as const, phase: null } : t)) }
        : state.plan,
      design: state.design?.running ? { ...state.design, running: false, writing: undefined, items: endSteps(state.design.items) } : state.design,
      items: endSteps(items)
    };
  }
}
