import { stat } from "node:fs/promises";
import type { PlanOverview, PlanSummary } from "@/core/plan/overview";
import type { AppRuntime } from "@/core/app/runtime";
import { createUiHub } from "@/client/web";
import type { UiBackend } from "@/client/web/server";
import type { ClientMessage, SessionSummary, UiEvent, UiInfo, UiState } from "@/client/web/state";

export interface FolderDeps {
  open(cwd: string): Promise<AppRuntime>;
  close(runtime: AppRuntime): Promise<void>;
  pick(current: string): Promise<string | undefined>;
  changed?(cwd: string): void | Promise<void>;
}

/** Ein Programm hat keinen Startordner wie das Terminal: Hier lässt sich das Projekt im laufenden Fenster wechseln. */
export class FolderSwitch implements UiBackend {
  private hub: ReturnType<typeof createUiHub>;
  private unsubscribe: () => void;
  private readonly listeners = new Set<(event: UiEvent) => void>();
  private picking = false;
  private switching = false;

  constructor(private runtime: AppRuntime, private readonly deps: FolderDeps) {
    this.hub = createUiHub(runtime);
    this.unsubscribe = this.hub.subscribe((event) => this.emit(event));
  }

  snapshot(): UiState { return this.hub.snapshot(); }
  sessions(): Promise<SessionSummary[]> { return this.hub.sessions(); }
  info(): UiInfo { return { ...this.hub.info(), folders: true }; }
  plans(): Promise<PlanSummary[]> { return this.hub.plans(); }
  plan(file: string): Promise<PlanOverview> { return this.hub.plan(file); }
  subscribe(listener: (event: UiEvent) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  async handle(message: ClientMessage): Promise<void> {
    if (this.switching) throw new Error("Der Ordner wird gerade gewechselt.");
    if (message.type !== "choose_folder") return this.hub.handle(message);
    if (this.picking) throw new Error("Die Ordnerauswahl ist schon offen.");
    this.assertIdle();
    this.picking = true;
    try {
      const current = this.runtime.runtimeContext.cwd;
      const folder = await this.deps.pick(current);
      if (!folder || folder === current) return;
      // Die Auswahl kann lange offen stehen
      this.assertIdle();
      await this.change(folder);
    } finally { this.picking = false; }
  }

  /** Hält laufende Arbeit an und wartet kurz, damit nichts halb geschrieben zurückbleibt. */
  async close(): Promise<void> {
    await this.hub.handle({ type: "stop" });
    for (let i = 0; i < 50 && this.snapshot().running; i += 1) await Bun.sleep(100);
    await this.deps.close(this.runtime);
  }

  notify(text: string): void { this.hub.events.onNotice?.(text); }

  private assertIdle(): void { if (this.snapshot().running) throw new Error("Der Agent arbeitet noch."); }
  private emit(event: UiEvent): void { for (const listener of this.listeners) listener(event); }

  private async change(folder: string): Promise<void> {
    this.switching = true;
    const added = this.runtime.addedEnv;
    const values = added.map((key) => [key, process.env[key]] as const);
    try {
      // Umgebungswerte aus den Einstellungen des alten Projekts gehen das neue nichts an
      for (const key of added) delete process.env[key];
      let next: AppRuntime;
      try { next = await this.deps.open(folder); }
      catch (error) { for (const [key, value] of values) if (value !== undefined) process.env[key] = value; throw error; }
      const old = this.runtime;
      this.unsubscribe();
      this.runtime = next;
      this.hub = createUiHub(next);
      this.unsubscribe = this.hub.subscribe((event) => this.emit(event));
      this.emit({ type: "reset", state: this.hub.snapshot() });
      await this.deps.close(old).catch(() => undefined);
      await this.deps.changed?.(folder);
    } finally { this.switching = false; }
  }
}

/** Fertig, sobald kein Fenster mehr verbunden ist. Die Frist überbrückt das Neuladen, `first` das erste Öffnen. */
export function untilClosed({ grace = 10_000, first = 120_000 } = {}): { count(windows: number): void; done: Promise<void> } {
  let finish: () => void = () => undefined;
  const done = new Promise<void>((resolve) => { finish = resolve; });
  let timer = setTimeout(finish, first);
  return {
    done,
    count(windows) {
      clearTimeout(timer);
      if (windows === 0) timer = setTimeout(finish, grace);
    }
  };
}

const isFolder = async (path: string | undefined): Promise<boolean> => path !== undefined && (await stat(path).then((s) => s.isDirectory(), () => false));

export async function chooseStart(given: string | undefined, remembered: string | undefined, pick: () => Promise<string | undefined>): Promise<string | undefined> {
  if (await isFolder(given)) return given;
  if (await isFolder(remembered)) return remembered;
  return pick();
}
