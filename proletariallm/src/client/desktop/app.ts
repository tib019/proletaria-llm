import { stat } from "node:fs/promises";
import { resolve } from "node:path";
import type { PlanOverview, PlanSummary } from "@/core/plan/overview";
import type { AppRuntime } from "@/core/app/runtime";
import type { StoredImage } from "@/core/images";
import { createUiHub } from "@/client/web";
import type { UiBackend } from "@/client/web/server";
import type { ClientMessage, SessionSummary, UiEvent, UiInfo, UiState } from "@/client/web/state";
import { AlreadyOpen } from "./instance";

export interface FolderDeps {
  open(cwd: string): Promise<AppRuntime>;
  close(runtime: AppRuntime): Promise<void>;
  pick(current: string): Promise<string | undefined>;
  changed?(cwd: string): void | Promise<void>;
}

/** Scheitert das Öffnen, bleibt von den Umgebungswerten des Ordners nichts zurück. */
async function restoringEnv<T>(job: () => Promise<T>): Promise<T> {
  const before = { ...process.env };
  try { return await job(); }
  catch (error) {
    for (const key of Object.keys(process.env)) if (!(key in before)) delete process.env[key];
    for (const [key, value] of Object.entries(before)) if (process.env[key] !== value) process.env[key] = value;
    throw error;
  }
}

/** Lässt sich der gemerkte Ordner nicht öffnen, käme man per Doppelklick sonst nie wieder hinein. */
export async function openFirst<T>(folder: string | undefined, deps: { open(folder: string): Promise<T>; pick(current: string): Promise<string | undefined>; report(text: string): Promise<void> }): Promise<T | undefined> {
  while (folder) {
    const current: string = folder;
    try { return await restoringEnv(() => deps.open(current)); }
    catch (error) {
      if (error instanceof AlreadyOpen) throw error;
      await deps.report(`${current}\n\n${error instanceof Error ? error.message : String(error)}\n\nWähle danach einen anderen Ordner.`);
    }
    folder = await deps.pick(current);
  }
  return undefined;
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
  async info(): Promise<UiInfo> { return { ...(await this.hub.info()), folders: true }; }
  image(id: string): Promise<StoredImage | undefined> { return this.hub.image(id); }
  plans(): Promise<PlanSummary[]> { return this.hub.plans(); }
  plan(file: string): Promise<PlanOverview> { return this.hub.plan(file); }
  get design(): UiBackend["design"] { return this.hub.design; }
  antiKi: UiBackend["antiKi"] = (view, params) => this.hub.antiKi(view, params);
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
    for (let i = 0; i < 50 && this.hub.busy; i += 1) {
      await Bun.sleep(100);
      // Was beim ersten Stopp noch geprüft wurde, kann inzwischen angelaufen sein
      await this.hub.handle({ type: "stop" });
    }
    await this.hub.handle({ type: "design_close" }).catch(() => undefined);
    await this.deps.close(this.runtime);
  }

  notify(text: string): void { this.hub.events.onNotice?.(text); }

  private assertIdle(): void { if (this.hub.busy) throw new Error("Der Agent arbeitet noch."); }
  private emit(event: UiEvent): void { for (const listener of this.listeners) listener(event); }

  private async change(folder: string): Promise<void> {
    this.switching = true;
    try {
      const next = await restoringEnv(() => {
        // Umgebungswerte aus den Einstellungen des alten Projekts gehen das neue nichts an
        for (const key of this.runtime.addedEnv) delete process.env[key];
        return this.deps.open(folder);
      });
      const old = this.runtime;
      // Handarbeit an einem offenen Entwurf bekommt noch ihre Fassung
      await this.hub.handle({ type: "design_close" }).catch(() => undefined);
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

/** Fertig, sobald kein Fenster mehr verbunden ist; `false`, wenn nie eines da war. Die Frist überbrückt das Neuladen, `first` das erste Öffnen. */
export function untilClosed({ grace = 10_000, first = 120_000 } = {}): { count(windows: number): void; done: Promise<boolean> } {
  let finish: (seen: boolean) => void = () => undefined;
  const done = new Promise<boolean>((resolve) => { finish = resolve; });
  let timer = setTimeout(() => finish(false), first);
  return {
    done,
    count(windows) {
      clearTimeout(timer);
      if (windows === 0) timer = setTimeout(() => finish(true), grace);
    }
  };
}

const isFolder = async (path: string | undefined): Promise<boolean> => path !== undefined && (await stat(path).then((s) => s.isDirectory(), () => false));

export async function chooseStart(given: string | undefined, remembered: string | undefined, pick: () => Promise<string | undefined>): Promise<string | undefined> {
  if (await isFolder(given)) return resolve(given!);
  if (await isFolder(remembered)) return remembered;
  return pick();
}
