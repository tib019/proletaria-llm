import type { PermissionMode } from "@/shared/types";

export type ToolStatus = "running" | "completed" | "failed" | "blocked";
export interface FileEdit { path: string; before: string; after: string }
export interface UiTodo { content: string; status: "pending" | "in_progress" | "completed" }

export type UiItem =
  | { id: string; kind: "user" | "assistant" | "thinking"; text: string }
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

export interface UiState {
  items: UiItem[];
  running: boolean;
  question: UiQuestion | null;
  todos: UiTodo[];
  status: UiStatus;
}

export type UiEvent =
  | { type: "reset"; state: UiState }
  | { type: "user"; text: string }
  | { type: "text"; text: string }
  | { type: "reasoning"; text: string }
  | { type: "notice"; text: string; level: "info" | "error" }
  | { type: "tool_start"; name: string; input: Record<string, unknown> }
  | { type: "tool_end"; status: Exclude<ToolStatus, "running">; output: string }
  | { type: "question"; question: UiQuestion | null }
  | { type: "todos"; todos: UiTodo[] }
  /** abgelehnter Auftrag, kommt zurück ins Eingabefeld */
  | { type: "returned"; text: string }
  | { type: "status"; status: UiStatus }
  | { type: "turn_start" }
  | { type: "turn_end" };

export type ClientMessage =
  | { type: "send"; text: string }
  | { type: "stop" }
  | { type: "answer"; id: string; value: string }
  | { type: "new_session" }
  | { type: "open_session"; id: string }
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
}

const MAX_SUMMARY = 120;
const MAX_OUTPUT = 20_000;

const EMPTY_STATUS: UiStatus = { cwd: "", sessionId: "", model: "", mode: "default", reasoning: null, contextPercent: null };

export function emptyState(status: UiStatus = EMPTY_STATUS): UiState {
  return { items: [], running: false, question: null, todos: [], status };
}

/** Das Wichtigste eines Werkzeugaufrufs in einer Zeile. */
export function summarize(input: Record<string, unknown>): string {
  if (Array.isArray(input.todos)) return `${input.todos.filter((todo) => todo?.status === "completed").length} von ${input.todos.length} erledigt`;
  const main = [input.command, input.file_path, input.pattern, input.url, input.query, input.description, input.skill].find((v) => typeof v === "string");
  const text = typeof main === "string" ? main : JSON.stringify(input);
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
    case "user": return add({ id, kind: "user", text: event.text });
    case "text": return grow("assistant", event.text);
    case "reasoning": return grow("thinking", event.text);
    case "notice": return add({ id, kind: "notice", text: event.text, level: event.level });
    case "tool_start": return add({ id, kind: "tool", name: event.name, summary: summarize(event.input), status: "running", output: "", edits: editsOf(event.name, event.input) });
    case "tool_end": {
      // Werkzeuge laufen nacheinander; Schritte eines Subagenten enden vor dem Aufruf, der ihn gestartet hat
      const index = items.findLastIndex((item) => item.kind === "tool" && item.status === "running");
      if (index < 0) return state;
      const { status } = event;
      const output = event.output.length > MAX_OUTPUT ? `${event.output.slice(0, MAX_OUTPUT)}\n[gekürzt]` : event.output;
      return { ...state, items: items.map((item, i) => (i === index && item.kind === "tool" ? { ...item, status, output } : item)) };
    }
    case "question": return { ...state, question: event.question };
    case "returned": return state;
    case "todos": return { ...state, todos: event.todos };
    case "status": return { ...state, status: event.status };
    case "turn_start": return { ...state, running: true };
    case "turn_end": return {
      ...state, running: false, question: null,
      items: items.map((item) => (item.kind === "tool" && item.status === "running" ? { ...item, status: "failed" as const } : item))
    };
  }
}
