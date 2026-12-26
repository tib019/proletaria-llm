import type { AgentEventSink } from "@/core/agent/types";
import type { PlanOverview, PlanSummary } from "@/core/plan/overview";
import type { ToolServices } from "@/runtime/tools";
import { MAX_IMAGES, type StoredImage } from "@/core/images";
import { PERMISSION_MODES, type ImageRef, type PermissionMode } from "@/shared/types";
import type { AntiKi, AntiKiView } from "./anti-ki";
import { applyEvent, emptyState, MAX_ANALYSIS_CHARS, MIN_ANALYSIS_CHARS, type ClientMessage, type SessionSummary, type UiEvent, type UiInfo, type UiItem, type UiQuestion, type UiState, type UiStatus, type UiUpload } from "./state";

export interface HubDeps {
  services: ToolServices;
  /** ein Auftrag bis zum Ende, inklusive Speichern */
  runTurn(text: string, images?: ImageRef[]): Promise<void>;
  /** prüft und speichert; scheitert eines, gilt keines */
  saveImages(uploads: UiUpload[]): Promise<ImageRef[]>;
  image(id: string): Promise<StoredImage | undefined>;
  items(): UiItem[];
  status(): UiStatus;
  newSession(): Promise<void>;
  openSession(id: string): Promise<void>;
  setMode(mode: PermissionMode): void;
  setReasoning(value: "on" | "off"): void;
  sessions(): Promise<SessionSummary[]>;
  info(): UiInfo | Promise<UiInfo>;
  plans(): Promise<PlanSummary[]>;
  plan(file: string): Promise<PlanOverview>;
  runPlan(file: string, range?: string): Promise<void>;
  antiKi: Pick<AntiKi, "read" | "analyze">;
  startDatabase(): Promise<void>;
}

type NewQuestion = UiQuestion extends infer Q ? (Q extends UiQuestion ? Omit<Q, "id"> : never) : never;

export const PLAN_MODE_REFUSAL = "Im Modus „Nur planen“ wird kein Plan ausgeführt.";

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
  /** Sitzungswechsel und Plan-Prüfung laden Dateien; solange darf kein Auftrag starten */
  private switching = false;
  private analyzing = false;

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
      },
      onPlan: (event) => this.emit({ type: "plan", event })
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
  /** Läuft etwas oder startet es gerade? */
  get busy(): boolean { return this.state.running || this.switching || this.analyzing; }
  sessions(): Promise<SessionSummary[]> { return this.deps.sessions(); }
  async info(): Promise<UiInfo> { return this.deps.info(); }
  image(id: string): Promise<StoredImage | undefined> { return this.deps.image(id); }
  plans(): Promise<PlanSummary[]> { return this.deps.plans(); }
  plan(file: string): Promise<PlanOverview> { return this.deps.plan(file); }
  antiKi(view: AntiKiView, params: URLSearchParams): Promise<unknown> { return this.deps.antiKi.read(view, params); }

  subscribe(listener: (event: UiEvent) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  async handle(input: ClientMessage): Promise<void> {
    switch (input.type) {
      case "send": {
        const text = input.text.trim();
        const uploads = input.images ?? [];
        if (!text && uploads.length === 0) return;
        this.assertIdle();
        const images = await this.saveImages(text, uploads);
        void this.run(text, () => this.deps.runTurn(text, images), images);
        return;
      }
      case "stop":
        this.controller?.abort();
        this.pending?.resolve("no");
        return;
      case "answer":
        if (this.pending?.id === input.id) this.pending.resolve(input.value);
        return;
      case "choose_folder": throw new Error("Einen anderen Ordner öffnest du, indem du dort proletaria --ui startest.");
      case "new_session": return this.switchSession(() => this.deps.newSession());
      case "open_session": return this.switchSession(() => this.deps.openSession(input.id));
      case "start_plan": return this.startPlan(input.file, input.digest, input.range);
      case "analyze": return this.analyze(input.text, input.counter);
      case "start_database": return this.deps.startDatabase();
      case "set_mode":
        if (!PERMISSION_MODES.includes(input.mode)) throw new Error("Unbekannter Modus.");
        this.deps.setMode(input.mode); this.emit({ type: "status", status: this.deps.status() }); return;
      case "set_reasoning": this.deps.setReasoning(input.value); this.emit({ type: "status", status: this.deps.status() }); return;
    }
  }

  /** Plan-Lauf und Analyse gehören zum Ordner, nicht zur Sitzung: Sie bleiben beim Wechsel sichtbar */
  private fresh({ plan, analysis }: Pick<UiState, "plan" | "analysis"> = { plan: null, analysis: null }): UiState {
    const items = this.deps.items();
    return { ...emptyState(this.deps.status()), items, plan: plan && { ...plan, from: items.length }, analysis };
  }

  private emit(event: UiEvent): void {
    this.state = applyEvent(this.state, event);
    for (const listener of this.listeners) listener(event);
  }

  private emitTodos(): void {
    this.emit({ type: "todos", todos: this.deps.services.todos.map(({ content, status }) => ({ content, status })) });
  }

  private assertIdle(): void {
    if (this.analyzing) throw new Error("Eine Analyse läuft noch.");
    if (this.busy) throw new Error("Der Agent arbeitet noch.");
  }

  private async saveImages(text: string, uploads: UiUpload[]): Promise<ImageRef[]> {
    if (uploads.length === 0) return [];
    if (uploads.length > MAX_IMAGES) throw new Error(`Höchstens ${MAX_IMAGES} Bilder je Nachricht.`);
    if (/^\/plan(\s|$)/.test(text)) throw new Error("/plan nimmt keine Bilder an.");
    this.switching = true;
    try { return await this.deps.saveImages(uploads); }
    finally { this.switching = false; }
  }

  private async analyze(text: string, counter: boolean): Promise<void> {
    this.assertIdle();
    if (text.trim().length < MIN_ANALYSIS_CHARS) throw new Error(`Der Text ist zu kurz, mindestens ${MIN_ANALYSIS_CHARS} Zeichen.`);
    if (text.length > MAX_ANALYSIS_CHARS) throw new Error(`Der Text ist zu lang, höchstens ${MAX_ANALYSIS_CHARS} Zeichen.`);
    this.analyzing = true;
    const controller = this.controller = new AbortController();
    void this.deps.antiKi.analyze(text, counter, controller.signal, (analysis) => this.emit({ type: "analysis", analysis }))
      .catch((error: unknown) => {
        if (this.state.analysis) this.emit({ type: "analysis", analysis: { ...this.state.analysis, running: false, phase: null, outcome: "failed", error: message(error) } });
      })
      .finally(() => { this.analyzing = false; });
  }

  private async startPlan(file: string, digest: string, range?: string): Promise<void> {
    this.assertIdle();
    this.switching = true;
    try {
      if (this.deps.status().mode === "plan") throw new Error(PLAN_MODE_REFUSAL);
      if ((await this.deps.plan(file)).digest !== digest) throw new Error("Der Plan wurde geändert. Bitte noch einmal ansehen.");
    } finally { this.switching = false; }
    void this.run(`/plan ${file}${range ? ` ${range}` : ""}`, () => this.deps.runPlan(file, range));
  }

  private async run(text: string, job: () => Promise<void>, images: ImageRef[] = []): Promise<void> {
    this.controller = new AbortController();
    this.deps.services.signal = this.controller.signal;
    this.emit({ type: "turn_start" });
    this.emit({ type: "user", text, ...(images.length ? { images } : {}) });
    try { await job(); }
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
      this.emit({ type: "reset", state: this.fresh(this.state) });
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

/** Beim Erlauben zählt jedes Zeichen: Hier wird nichts gekürzt und keine wirksame Angabe verschwiegen. */
function fullDetail(toolName: string, input: Record<string, unknown>): string {
  const tool = toolName.split(": ").at(-1)!;
  const withRest = (main: string, shown: string[]) => {
    const rest = Object.entries(input).filter(([name]) => !shown.includes(name)).map(([name, value]) => `${name}: ${JSON.stringify(value)}`);
    return rest.length ? `${main}\n\n${rest.join("\n")}` : main;
  };
  if (tool === "bash" && typeof input.command === "string") return withRest(input.command, ["command", "description"]);
  // Vorher und Nachher zeigt die Karte darunter
  if ((tool === "edit" || tool === "write") && typeof input.file_path === "string") return withRest(input.file_path, ["file_path", "old_string", "new_string", "content"]);
  if (tool === "multi_edit" && typeof input.file_path === "string" && Array.isArray(input.edits)) {
    const all = input.edits.flatMap((edit, i) => (edit?.replace_all ? [i + 1] : []));
    return withRest(input.file_path, ["file_path", "edits"]) + (all.length ? `\n\nreplace_all bei Änderung ${all.join(", ")}` : "");
  }
  return JSON.stringify(input, null, 2);
}
