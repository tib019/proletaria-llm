import type { AgentEventSink, AgentRunInfo, AgentRunSink } from "@/core/agent/types";
import type { PlanOverview, PlanSummary } from "@/core/plan/overview";
import type { ToolServices } from "@/runtime/tools";
import { MAX_IMAGES, type StoredImage } from "@/core/images";
import { killTree } from "@/runtime/tools/core/bashTool";
import { PERMISSION_MODES, type ImageRef, type PermissionMode } from "@/shared/types";
import type { AntiKi, AntiKiView } from "./anti-ki";
import type { ExtensionStore } from "@/runtime/extensions/install";
import type { ExtensionBackend } from "./server";
import { parseOp, parseStyle, variantBriefs, type VariantBrief } from "@/core/design";
import type { DesignDesk } from "./design";
import { cleanTitle } from "./sessions";
import { applyEvent, emptyState, MAX_ANALYSIS_CHARS, MIN_ANALYSIS_CHARS, type ClientMessage, type JobStep, type IssueList, type ProjectSummary, type SessionSummary, type UiJob, type UiEvent, type UiInfo, type UiItem, type UiQuestion, type UiState, type UiStatus, type UiUpload , type DesignHistory } from "./state";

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
  renameSession(id: string, title: string): Promise<void>;
  /** Ist es die offene, beginnt vorher eine neue */
  deleteSession(id: string): Promise<void>;
  projects(): Promise<ProjectSummary[]>;
  /** legt eine Datei im Projekt ab, Ergebnis ist ihr Pfad */
  saveFile(name: string, bytes: Uint8Array): Promise<string>;
  issues(): Promise<IssueList>;
  setMode(mode: PermissionMode): void;
  setReasoning(value: "on" | "off"): void;
  sessions(): Promise<SessionSummary[]>;
  info(): UiInfo | Promise<UiInfo>;
  plans(): Promise<PlanSummary[]>;
  plan(file: string): Promise<PlanOverview>;
  runPlan(file: string, range?: string): Promise<void>;
  antiKi: Pick<AntiKi, "read" | "analyze">;
  startDatabase(): Promise<void>;
  design: DesignDesk;
  /** fehlt nur, wo niemand hochlädt */
  extensions?: ExtensionStore;
}

type NewQuestion = UiQuestion extends infer Q ? (Q extends UiQuestion ? Omit<Q, "id"> : never) : never;

export const PLAN_MODE_REFUSAL = "Im Modus „Nur planen“ wird kein Plan ausgeführt.";

const SHELL_POLL_MS = 1000;
const SHELL_OUTPUT = 20_000;

const MAX_DESIGN_TITLE = 80;
const MAX_DESIGN_PURPOSE = 6000;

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
  private revision = 0;
  /** Handgriffe an einem Entwurf, einer nach dem anderen */
  private hands: Promise<unknown> = Promise.resolve();
  private readonly stops = new Map<string, () => void>();
  private readonly stoppedShells = new Set<string>();
  private shellTimer?: ReturnType<typeof setInterval>;

  constructor(private readonly deps: HubDeps) {
    this.state = this.fresh();
    this.events = {
      onText: (text) => this.emit({ type: "text", text }),
      onReasoning: (text) => this.emit({ type: "reasoning", text }),
      onToolProgress: ({ toolName, path, chars }) => this.emit({ type: "tool_progress", name: toolName, path, chars }),
      onNotice: (text) => this.emit({ type: "notice", text, level: "info" }),
      onToolStart: (name, input) => this.emit({ type: "tool_start", name, input }),
      onToolEnd: (_name, result) => {
        this.emit({ type: "tool_end", status: result.status, output: result.content });
        this.emitTodos();
        this.syncShells();
      },
      onAgentStart: (run) => this.startJob(run),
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
  projects(): Promise<ProjectSummary[]> { return this.deps.projects(); }
  attach(name: string, bytes: Uint8Array): Promise<string> { return this.deps.saveFile(name, bytes); }
  get store(): ExtensionStore {
    if (!this.deps.extensions) throw new Error("Erweiterungen lassen sich hier nicht verwalten.");
    return this.deps.extensions;
  }
  /** Ohne Neuladen: Was sich ändert, gilt erst beim nächsten Start */
  get extensions(): ExtensionBackend {
    const later = async (change: Promise<string>) => {
      const done = await change;
      this.emit({ type: "sessions_changed" });
      return `${done} Wirkt nach dem nächsten Start.`;
    };
    return {
      inspect: async (files) => this.store.inspect(files),
      install: async (token, programs) => later(this.store.install(token, programs)),
      remove: async (kind, name) => later(this.store.remove(kind, name))
    };
  }
  issues(): Promise<IssueList> { return this.deps.issues(); }
  /** Im Browser gibt es kein Auswahlfenster des Systems */
  async pickFolder(): Promise<string | undefined> { throw new Error("Einen Ordner auswählen geht nur im Programm."); }
  async info(): Promise<UiInfo> { return this.deps.info(); }
  image(id: string): Promise<StoredImage | undefined> { return this.deps.image(id); }
  plans(): Promise<PlanSummary[]> { return this.deps.plans(); }
  plan(file: string): Promise<PlanOverview> { return this.deps.plan(file); }
  antiKi(view: AntiKiView, params: URLSearchParams): Promise<unknown> { return this.deps.antiKi.read(view, params); }

  get design(): Pick<DesignDesk, "list" | "preview" | "export" | "style"> { return this.deps.design; }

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
      case "stop_job": return this.stopJob(input.id);
      case "answer":
        if (this.pending?.id === input.id) this.pending.resolve(input.value);
        return;
      case "choose_folder": throw new Error("Einen anderen Ordner öffnest du, indem du dort proletaria --ui startest.");
      case "new_session": return this.switchSession(() => this.deps.newSession());
      case "open_session": this.assertHere(input.folder); return this.switchSession(() => this.deps.openSession(input.id));
      case "rename_session":
        this.assertHere(input.folder);
        await this.deps.renameSession(input.id, cleanTitle(input.title));
        this.emit({ type: "sessions_changed" });
        return;
      case "delete_session": {
        this.assertHere(input.folder);
        const remove = () => this.deps.deleteSession(input.id);
        // Die offene Sitzung schreibt am Ende eines Auftrags wieder in ihre Datei
        await (input.id === this.deps.status().sessionId ? this.switchSession(remove) : remove());
        this.emit({ type: "sessions_changed" });
        return;
      }
      case "open_project": this.assertHere(input.folder); return;
      case "start_plan": return this.startPlan(input.file, input.digest, input.range);
      case "analyze": return this.analyze(input.text, input.counter);
      case "start_database": return this.deps.startDatabase();
      case "design_create": return this.createDesign(input);
      case "design_open": return this.openDesign(input.name);
      case "design_close": return this.closeDesign();
      case "design_send": return this.sendDesign(input);
      case "design_style": {
        const style = input.style === null ? null : parseStyle(input.style);
        if (style === undefined) throw new Error("Diese Angaben ergeben keinen Stil.");
        return this.deps.design.setStyle(style);
      }
      case "design_pick": return this.pickDesign(input.name, input.version);
      case "design_restore": return this.restoreDesign(input.name, input.version);
      case "design_edit_by_hand": {
        const op = parseOp(input.op);
        if (!op) throw new Error("Unbekannter Handgriff.");
        return this.byHand(input.name, () => this.deps.design.edit(input.name, op));
      }
      case "design_picture": {
        const { name, image, selected } = input;
        return this.byHand(name, () => this.deps.design.addPicture(name, Buffer.from(image.data, "base64"), selected));
      }
      case "design_step_by_hand": {
        const { name, direction } = input;
        if (direction !== "undo" && direction !== "redo") throw new Error("Unbekannter Handgriff.");
        return this.byHand(name, () => this.deps.design.step(name, direction));
      }
      case "set_mode":
        if (!PERMISSION_MODES.includes(input.mode)) throw new Error("Unbekannter Modus.");
        this.deps.setMode(input.mode); this.emit({ type: "status", status: this.deps.status() }); return;
      case "set_reasoning": this.deps.setReasoning(input.value); this.emit({ type: "status", status: this.deps.status() }); return;
    }
  }

  /** Plan-Lauf, Analyse, Entwurf und Hintergrundbefehle gehören zum Ordner, nicht zur Sitzung: Sie bleiben beim Wechsel sichtbar */
  private fresh({ plan, analysis, jobs, design }: Pick<UiState, "plan" | "analysis" | "jobs" | "design"> = { plan: null, analysis: null, jobs: [], design: null }): UiState {
    const items = this.deps.items();
    return { ...emptyState(this.deps.status()), items, plan: plan && { ...plan, from: items.length }, analysis, design, jobs: jobs.filter((job) => job.kind === "shell") };
  }

  private emit(event: UiEvent): void {
    this.state = applyEvent(this.state, event);
    for (const listener of this.listeners) listener(event);
  }

  private emitTodos(): void {
    this.emit({ type: "todos", todos: this.deps.services.todos.map(({ content, status }) => ({ content, status })) });
  }

  private startJob(run: AgentRunInfo): AgentRunSink {
    const id = crypto.randomUUID();
    if (run.stop) this.stops.set(id, run.stop);
    this.emit({ type: "job", job: {
      id, kind: "agent", title: run.title, agent: run.agent, model: run.model, prompt: run.prompt, status: "running", startedAt: Date.now(), endedAt: null,
      items: [], output: "", planned: run.planned ?? false, stoppable: Boolean(run.stop)
    } });
    const step = (event: JobStep) => this.emit({ type: "job_step", id, step: event });
    return {
      onText: (text) => step({ type: "text", text }),
      onReasoning: (text) => step({ type: "reasoning", text }),
      onToolProgress: ({ toolName, path, chars }) => step({ type: "tool_progress", name: toolName, path, chars }),
      onNotice: (text) => step({ type: "notice", text, level: "info" }),
      onToolStart: (name, input) => step({ type: "tool_start", name, input }),
      onToolEnd: (_name, result) => { step({ type: "tool_end", status: result.status, output: result.content }); this.syncShells(); },
      onEnd: (status, error) => {
        this.stops.delete(id);
        if (error) step({ type: "notice", text: error, level: "error" });
        this.emit({ type: "job_end", id, status, at: Date.now() });
      }
    };
  }

  private stopJob(id: string): void {
    const shell = this.deps.services.shells.get(id);
    if (shell?.exitCode === null) { this.stoppedShells.add(id); killTree(shell.child); return; }
    // Eine offene Rückfrage kann nur von diesem Agenten kommen: Es arbeitet immer nur einer
    const stop = this.stops.get(id);
    if (stop) { stop(); this.pending?.resolve("no"); }
  }

  /** Hintergrundbefehle melden sich nicht selbst: nachsehen, solange einer läuft. */
  private syncShells(): void {
    const { shells } = this.deps.services;
    for (const shell of shells.values()) {
      const old = this.state.jobs.find((job) => job.id === shell.id);
      if (old && old.status !== "running") continue;
      const status: UiJob["status"] = shell.exitCode === null ? "running" : this.stoppedShells.has(shell.id) ? "stopped" : shell.exitCode === 0 ? "done" : "failed";
      const output = shell.output.length > SHELL_OUTPUT ? `[Anfang gekürzt]\n${shell.output.slice(-SHELL_OUTPUT)}` : shell.output;
      if (old && old.status === status && old.output === output) continue;
      this.emit({ type: "job", job: {
        id: shell.id, kind: "shell", title: shell.command, agent: "", model: "", prompt: shell.command, status, startedAt: Date.parse(shell.startedAt),
        endedAt: status === "running" ? null : Date.now(), items: [], output, planned: false, stoppable: true
      } });
    }
    // Der Agent selbst hat sie mit kill_shell beendet
    for (const job of this.state.jobs) if (job.kind === "shell" && job.status === "running" && !shells.has(job.id)) this.emit({ type: "job_end", id: job.id, status: "stopped", at: Date.now() });
    const running = this.state.jobs.some((job) => job.kind === "shell" && job.status === "running");
    if (running && !this.shellTimer) { this.shellTimer = setInterval(() => this.syncShells(), SHELL_POLL_MS); this.shellTimer.unref?.(); }
    if (!running) { clearInterval(this.shellTimer); this.shellTimer = undefined; }
  }

  private assertHere(folder: string | undefined): void {
    if (folder !== undefined && folder !== this.deps.status().cwd) throw new Error("Dieses Projekt lässt sich nur im Programm öffnen.");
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

  private assertDesignFree(): void { if (this.state.design?.running || this.switching) throw new Error("Der Entwurf wird gerade geändert."); }

  private assertDesignTurn(): void {
    this.assertIdle();
    if (this.deps.status().mode === "plan") throw new Error("Im Modus „Nur planen“ wird nichts entworfen. Den Modus änderst du im Bereich „Agent“.");
  }

  /** Braucht kein Modell und geht deshalb auch, während der Agent woanders arbeitet. */
  private byHand(name: string, change: () => Promise<DesignHistory>): Promise<void> {
    const done = this.hands.then(async () => {
      this.assertDesignFree();
      if (this.state.design?.name !== name) throw new Error("Dieser Entwurf ist nicht mehr offen.");
      try { this.designChanged(this.state.design.versions, await change()); }
      catch (error) {
        // Der Verlauf kann dabei hinfällig geworden sein
        this.emit({ type: "design", design: this.state.design && { ...this.state.design, history: this.deps.design.history() } });
        throw error;
      }
    });
    this.hands = done.catch(() => { /* bekommt, wer den Handgriff geschickt hat */ });
    return done;
  }

  /** Danach steht jeder Handgriff in der Datei. Bis zum nächsten await kommt kein neuer dazwischen. */
  private async handsDone(): Promise<void> {
    for (let last; last !== this.hands; ) { last = this.hands; await last; }
  }

  private designChanged(versions: number[], history = this.deps.design.history()): void {
    this.emit({ type: "design_changed", versions, revision: (this.revision += 1), history });
  }

  private async closeDesign(): Promise<void> {
    await this.handsDone();
    this.assertDesignFree();
    const { design } = this.state;
    if (!design) return;
    this.switching = true;
    // Scheitert die Fassung, etwa weil der Ordner gelöscht wurde, muss Schließen trotzdem gehen; Handarbeit steht in der Datei
    try { await this.deps.design.save(design.name).catch(() => undefined); this.deps.design.forget(); this.emit({ type: "design", design: null }); }
    finally { this.switching = false; }
  }

  private async openDesign(name: string): Promise<void> {
    await this.handsDone();
    this.assertDesignFree();
    this.switching = true;
    try { await this.loadDesign(name); }
    finally { this.switching = false; }
  }

  private async loadDesign(name: string): Promise<void> {
    const design = await this.deps.design.open(name);
    // Wechsel ohne Schließen: Auch dann bekommt Handarbeit am bisherigen ihre Fassung
    if (this.state.design && this.state.design.name !== name) await this.deps.design.save(this.state.design.name).catch(() => undefined);
    this.deps.design.forget();
    this.emit({ type: "design", design: { ...design, variants: design.variants && { ready: design.variants, coming: [] }, running: false, revision: (this.revision += 1), history: this.deps.design.history() } });
  }

  private async createDesign({ title, kind, purpose, audience, tone, size, blank = false, variants = kind === "logo" ? 3 : 1, check, style, images: uploads = [] }: Extract<ClientMessage, { type: "design_create" }>): Promise<void> {
    await this.handsDone();
    const empty = blank === true && kind === "canvas";
    // Leer beginnen braucht kein Modell
    if (empty) this.assertDesignFree(); else this.assertDesignTurn();
    const [name, goal] = [title.trim(), purpose.trim()];
    if (kind !== "webseite" && kind !== "app" && kind !== "canvas" && kind !== "logo") throw new Error("Unbekannte Art.");
    if (variants !== 1 && variants !== 3) throw new Error("Es gibt eine oder drei Varianten.");
    if (!name || (!goal && !empty)) throw new Error("Titel und Zweck werden gebraucht.");
    if (name.length > MAX_DESIGN_TITLE || goal.length > MAX_DESIGN_PURPOSE) throw new Error(`Höchstens ${MAX_DESIGN_TITLE} Zeichen für den Titel und ${MAX_DESIGN_PURPOSE} für den Zweck.`);
    // Erst die Bilder: Scheitert eines, soll kein leerer Entwurf zurückbleiben
    const images = empty ? [] : await this.saveImages("", uploads);
    if (empty) this.assertDesignFree(); else this.assertIdle();
    this.switching = true;
    let created: string;
    try { created = await this.deps.design.create({ title: name, kind, purpose: goal, size, blank: empty, check, style }); await this.loadDesign(created); }
    finally { this.switching = false; }
    if (empty) return;
    const text = [
      `Entwirf ${{ app: "die App", webseite: "die Webseite", canvas: "die Canvas", logo: "das Logo" }[kind]} „${name}“.`, `Zweck: ${goal}`,
      audience.trim() && `Für wen: ${audience.trim()}`, tone.trim() && `Ton: ${tone.trim()}`, images.length > 0 && "Vorlage: siehe Bild."
    ].filter(Boolean).join("\n");
    void this.runDesign(created, { text, images }, variants === 3 ? variantBriefs(kind) : []);
  }

  private async sendDesign({ name, text: raw, selected, images: uploads = [] }: Extract<ClientMessage, { type: "design_send" }>): Promise<void> {
    const text = raw.trim();
    if (!text && uploads.length === 0) return;
    await this.handsDone();
    this.assertDesignTurn();
    this.assertPicked(name);
    this.switching = true;
    let images: ImageRef[];
    try {
      // Jetzt ablehnen, dann kommt der Text zurück ins Eingabefeld
      if (selected !== undefined && !(await this.deps.design.has(name, selected))) throw new Error("Das gewählte Element gibt es nicht mehr.");
      images = await this.saveImages("", uploads);
    } finally { this.switching = false; }
    void this.runDesign(name, { text, selected, images });
  }

  private assertPicked(name: string): void {
    if (this.state.design?.name !== name) throw new Error("Dieser Entwurf ist nicht mehr offen.");
    if (this.state.design.variants) throw new Error("Nimm erst eine Variante.");
  }

  private async pickDesign(name: string, version: number): Promise<void> {
    await this.handsDone();
    this.assertIdle();
    if (this.state.design?.name !== name) throw new Error("Dieser Entwurf ist nicht mehr offen.");
    this.switching = true;
    try { await this.deps.design.pick(name, version); await this.loadDesign(name); }
    finally { this.switching = false; }
  }

  private async restoreDesign(name: string, version: number): Promise<void> {
    await this.handsDone();
    this.assertIdle();
    this.assertPicked(name);
    this.switching = true;
    try { const versions = await this.deps.design.restore(name, version); this.deps.design.forget(); this.designChanged(versions); }
    finally { this.switching = false; }
  }

  /** briefs: je Richtung ein eigener Lauf mit eigenem Gespräch */
  private async runDesign(name: string, order: { text: string; selected?: string; images: ImageRef[] }, briefs: VariantBrief[] = []): Promise<void> {
    const { design } = this.state;
    if (design?.name !== name) return;
    const controller = this.controller = new AbortController();
    this.deps.services.signal = controller.signal;
    const step = (event: Extract<UiEvent, { type: "design_step" }>["step"]) => this.emit({ type: "design_step", step: event });
    const changed = (versions: number[]) => { this.deps.design.forget(); this.designChanged(versions); };
    this.emit({ type: "turn_start" });
    const comparing = (coming: string[], ready = this.state.design?.variants?.ready ?? []) => {
      if (this.state.design) this.emit({ type: "design", design: { ...this.state.design, variants: ready.length || coming.length ? { ready, coming } : undefined } });
    };
    this.emit({ type: "design", design: { ...design, running: true, ...(briefs.length ? { variants: { ready: [], coming: briefs.map((b) => b.title) } } : {}) } });
    const work = async (turn: typeof order & { fresh?: boolean; named?: boolean }) => {
      step({ type: "user", text: turn.text, ...(turn.images.length ? { images: turn.images } : {}) });
      await this.deps.design.run(name, turn, {
        onText: (text) => step({ type: "text", text }),
        onReasoning: (text) => step({ type: "reasoning", text }),
        onToolProgress: ({ toolName, path, chars }) => step({ type: "tool_progress", name: toolName, path, chars }),
        onNotice: (text) => step({ type: "notice", text, level: "info" }),
        onToolStart: (tool, input) => step({ type: "tool_start", name: tool, input }),
        onToolEnd: (tool, result) => {
          step({ type: "tool_end", status: result.status, output: result.content });
          if (result.status === "completed" && tool !== "design_read") changed(this.state.design?.versions ?? []);
        }
      }, controller.signal);
    };
    try {
      // Was der Nutzer selbst an der Datei geändert hat, bekommt vorher seine eigene Fassung
      await this.deps.design.save(name);
      if (briefs.length === 0) await work(order);
      for (const [i, brief] of briefs.entries()) {
        if (controller.signal.aborted) break;
        try { await work({ ...order, text: `${order.text}\nRichtung: ${brief.title}. ${brief.text}`, fresh: true, named: brief.named }); }
        catch (error) { step({ type: "notice", text: message(error), level: "error" }); }
        const kept = await this.deps.design.keepVariant(name, brief.title);
        if (!kept && !controller.signal.aborted) step({ type: "notice", text: `Die Richtung „${brief.title}“ ist nicht zustande gekommen.`, level: "info" });
        const { versions, variants } = await this.deps.design.open(name);
        changed(versions);
        comparing(briefs.slice(i + 1).map((b) => b.title), variants ?? []);
      }
    } catch (error) { step({ type: "notice", text: message(error), level: "error" }); }
    if (briefs.length) comparing([]);
    if (controller.signal.aborted) step({ type: "notice", text: "Angehalten.", level: "info" });
    try { changed(await this.deps.design.save(name)); }
    catch (error) { step({ type: "notice", text: message(error), level: "error" }); }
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
