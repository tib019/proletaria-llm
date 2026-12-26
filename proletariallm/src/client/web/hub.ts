import type { AgentEventSink } from "@/core/agent/types";
import type { ToolServices } from "@/runtime/tools";
import { PERMISSION_MODES, type PermissionMode } from "@/shared/types";
import { applyEvent, emptyState, type ClientMessage, type SessionSummary, type UiEvent, type UiInfo, type UiItem, type UiQuestion, type UiState, type UiStatus } from "./state";

export interface HubDeps {
  services: ToolServices;
  /** ein Auftrag bis zum Ende, inklusive Speichern */
  runTurn(text: string): Promise<void>;
  items(): UiItem[];
  status(): UiStatus;
  newSession(): Promise<void>;
  openSession(id: string): Promise<void>;
  setMode(mode: PermissionMode): void;
  setReasoning(value: "on" | "off"): void;
  sessions(): Promise<SessionSummary[]>;
  info(): UiInfo;
}

type NewQuestion = UiQuestion extends infer Q ? (Q extends UiQuestion ? Omit<Q, "id"> : never) : never;

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Steht zwischen Agent und Fenstern: hält den Stand, verteilt Ereignisse und wartet auf Antworten des Nutzers. */
export class UiHub {
  readonly events: AgentEventSink;
  private state: UiState;
  private readonly listeners = new Set<(event: UiEvent) => void>();
  private readonly allowed = new Set<string>();
  private controller?: AbortController;
  private pending?: { id: string; resolve: (value: string) => void };
  /** Es ist immer nur eine Frage offen, weitere warten */
  private queue: Promise<unknown> = Promise.resolve();
  /** Sitzungswechsel laden Dateien; solange darf kein Auftrag starten */
  private switching = false;

  constructor(private readonly deps: HubDeps) {
    this.state = this.fresh();
    this.events = {
      onText: (text) => this.emit({ type: "text", text }),
      onReasoning: (text) => this.emit({ type: "reasoning", text }),
      onNotice: (text) => this.emit({ type: "notice", text, level: "info" }),
      onToolStart: (name, input) => this.emit({ type: "tool_start", name, input }),
      onToolEnd: (_name, result) => {
        this.emit({ type: "tool_end", status: result.status, output: result.content });
        this.emitTodos();
      }
    };
    deps.services.askPermission = async (toolName, input, reason) => {
      const canAlways = !reason.includes("Guard");
      const granted = () => canAlways && this.allowed.has(toolName);
      if (granted()) return true;
      const answer = await this.ask({ kind: "permission", toolName, detail: fullDetail(toolName, input), reason, canAlways }, () => (granted() ? "once" : undefined));
      if (answer === "always" && canAlways) this.allowed.add(toolName);
      return answer === "once" || (answer === "always" && canAlways);
    };
    deps.services.askUser = (text, options = []) => this.ask({ kind: "question", text, options });
  }

  snapshot(): UiState { return this.state; }
  sessions(): Promise<SessionSummary[]> { return this.deps.sessions(); }
  info(): UiInfo { return this.deps.info(); }

  subscribe(listener: (event: UiEvent) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  async handle(input: ClientMessage): Promise<void> {
    switch (input.type) {
      case "send": {
        const text = input.text.trim();
        if (!text) return;
        this.assertIdle();
        void this.run(text);
        return;
      }
      case "stop":
        this.controller?.abort();
        this.pending?.resolve("no");
        return;
      case "answer":
        if (this.pending?.id === input.id) this.pending.resolve(input.value);
        return;
      case "new_session": return this.switchSession(() => this.deps.newSession());
      case "open_session": return this.switchSession(() => this.deps.openSession(input.id));
      case "set_mode":
        if (!PERMISSION_MODES.includes(input.mode)) throw new Error("Unbekannter Modus.");
        this.deps.setMode(input.mode); this.emit({ type: "status", status: this.deps.status() }); return;
      case "set_reasoning": this.deps.setReasoning(input.value); this.emit({ type: "status", status: this.deps.status() }); return;
    }
  }

  private fresh(): UiState { return { ...emptyState(this.deps.status()), items: this.deps.items() }; }

  private emit(event: UiEvent): void {
    this.state = applyEvent(this.state, event);
    for (const listener of this.listeners) listener(event);
  }

  private emitTodos(): void {
    this.emit({ type: "todos", todos: this.deps.services.todos.map(({ content, status }) => ({ content, status })) });
  }

  private assertIdle(): void {
    if (this.state.running || this.switching) throw new Error("Der Agent arbeitet noch.");
  }

  private async run(text: string): Promise<void> {
    this.controller = new AbortController();
    this.deps.services.signal = this.controller.signal;
    this.emit({ type: "turn_start" });
    this.emit({ type: "user", text });
    try { await this.deps.runTurn(text); }
    catch (error) { this.emit({ type: "notice", text: message(error), level: "error" }); }
    if (this.controller.signal.aborted) this.emit({ type: "notice", text: "Angehalten.", level: "info" });
    this.emitTodos();
    this.emit({ type: "status", status: this.deps.status() });
    this.emit({ type: "turn_end" });
  }

  private async switchSession(change: () => Promise<void>): Promise<void> {
    this.assertIdle();
    this.switching = true;
    try {
      await change();
      this.allowed.clear();
      this.emit({ type: "reset", state: this.fresh() });
    } finally { this.switching = false; }
  }

  private ask(question: NewQuestion, skip?: () => string | undefined): Promise<string> {
    const next = this.queue.then(async () => {
      if (this.deps.services.signal?.aborted) return "no";
      const known = skip?.();
      if (known) return known;
      const id = crypto.randomUUID();
      const answer = await new Promise<string>((resolve) => {
        this.pending = { id, resolve };
        this.emit({ type: "question", question: { ...question, id } as UiQuestion });
      });
      this.pending = undefined;
      this.emit({ type: "question", question: null });
      return answer;
    });
    this.queue = next;
    return next;
  }
}

/** Beim Erlauben zählt jedes Zeichen: Hier wird nichts gekürzt und kein Feld verschwiegen. */
function fullDetail(toolName: string, input: Record<string, unknown>): string {
  if (toolName.endsWith("bash") && typeof input.command === "string") return input.command;
  // Bei Dateien stehen die Änderungen schon als Vorher/Nachher im Verlauf
  if (/(^|\W)(edit|multi_edit|write)$/.test(toolName) && typeof input.file_path === "string") return input.file_path;
  return JSON.stringify(input, null, 2);
}
