import { stat } from "node:fs/promises";
import { resolve } from "node:path";
import type { PlanOverview, PlanSummary } from "@/core/plan/overview";
import type { AppRuntime } from "@/core/app/runtime";
import type { StoredImage } from "@/core/images";
import { complete } from "@/core/app/complete";
import { createUiHub } from "@/client/web";
import type { FirmaDesk } from "@/client/web/firma";
import type { ExtensionBackend, UiBackend } from "@/client/web/server";
import type { ClientMessage, IssueList, ProjectSummary, SessionSummary, UiEvent, UiInfo, UiState } from "@/client/web/state";
import { currentBranch } from "@/core/context/git";
import { listSessions } from "@/client/web/history";
import { cleanTitle, deleteStoredSession, renameStoredSession } from "@/client/web/sessions";
import { checkpointRuntime } from "@/persistence/session";
import type { ExtensionStore } from "@/runtime/extensions/install";
import { AlreadyOpen, claimFolder, folderKey, type Claim } from "./instance";

export interface FolderDeps {
  open(cwd: string): Promise<AppRuntime>;
  close(runtime: AppRuntime): Promise<void>;
  /** title: Überschrift des Auswahlfensters */
  pick(current: string, title?: string): Promise<string | undefined>;
  changed?(cwd: string): void | Promise<void>;
  /** Ordner, die schon einmal offen waren; nur sie darf das Fenster ohne Auswahl öffnen */
  projects?(): Promise<string[]>;
  /** Anspruch auf einen Ordner; eine Adresse heißt, ein anderes Programm hat ihn offen */
  hold?(folder: string): Promise<Claim | { url: string }>;
  /** Ablage der Erweiterungen; Tests geben ihre eigene */
  extensions?: ExtensionStore;
}

/**
 * Beim Neuladen öffnet das Programm einen Ordner, den es selbst schon hält: Er behält seinen Anspruch,
 * und frei wird er erst, wenn keine Laufzeit ihn mehr braucht.
 */
export function keepClaims(take: (folder: string) => Promise<Claim | { url: string }> = claimFolder): (folder: string) => Promise<Claim | { url: string }> {
  const held = new Map<string, { claim: Claim; users: number }>();
  return async (folder) => {
    const key = folderKey(folder);
    let entry = held.get(key);
    if (!entry) {
      const claim = await take(folder);
      if ("url" in claim) return claim;
      held.set(key, (entry = { claim, users: 0 }));
    }
    const own = entry;
    own.users += 1;
    let released = false;
    return {
      publish: (url) => own.claim.publish(url),
      async release() {
        if (released) return;
        released = true;
        if ((own.users -= 1) > 0) return;
        held.delete(key);
        await own.claim.release();
      }
    };
  };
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
  private office: { desk?: FirmaDesk; hinweis?: string } = {};

  constructor(private runtime: AppRuntime, private readonly deps: FolderDeps) {
    this.hub = createUiHub(runtime, deps.extensions);
    this.unsubscribe = this.hub.subscribe((event) => this.emit(event));
  }

  snapshot(): UiState { return this.hub.snapshot(); }
  sessions(): Promise<SessionSummary[]> { return this.hub.sessions(); }
  attach(name: string, bytes: Uint8Array): Promise<string> { return this.hub.attach(name, bytes); }
  issues(): Promise<IssueList> { return this.hub.issues(); }
  async pickFolder(): Promise<string | undefined> {
    if (this.picking) throw new Error("Die Ordnerauswahl ist schon offen.");
    this.picking = true;
    try { return await this.deps.pick(this.runtime.runtimeContext.cwd, "Ordner für diesen Auftrag wählen"); }
    finally { this.picking = false; }
  }
  async projects(): Promise<ProjectSummary[]> {
    const here = this.runtime.runtimeContext.cwd;
    const others = ((await this.deps.projects?.()) ?? []).filter((folder) => folderKey(folder) !== folderKey(here));
    return [...(await this.hub.projects()), ...(await Promise.all(others.map(async (folder) => ({ folder, branch: await currentBranch(folder), sessions: await listSessions(folder) }))))];
  }
  async info(): Promise<UiInfo> { return { ...(await this.hub.info()), folders: true, firma: { hinweis: this.office.hinweis } }; }

  /** Die Firma steht über den Projekten: Ein Ordnerwechsel lässt sie unberührt. */
  get firma(): FirmaDesk | undefined { return this.office.desk; }
  useFirma(office: { desk?: FirmaDesk; hinweis?: string }): void { this.office = office; }
  /** Ist das Modell frei? */
  get idle(): boolean { return !this.switching && !this.hub.busy; }
  ask(system: string, prompt: string): Promise<string> { return complete(this.runtime, system, prompt); }
  image(id: string): Promise<StoredImage | undefined> { return this.hub.image(id); }
  plans(): Promise<PlanSummary[]> { return this.hub.plans(); }
  plan(file: string): Promise<PlanOverview> { return this.hub.plan(file); }
  get design(): UiBackend["design"] { return this.hub.design; }
  get extensions(): ExtensionBackend {
    return {
      inspect: async (files) => this.hub.store.inspect(files),
      install: (token, programs) => this.apply(async () => (await this.hub.store.install(token, programs)).replace(/ installiert\.$/, " jetzt da.")),
      remove: (kind, name) => this.apply(() => this.hub.store.remove(kind, name))
    };
  }
  antiKi: UiBackend["antiKi"] = (view, params) => this.hub.antiKi(view, params);
  subscribe(listener: (event: UiEvent) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  async handle(message: ClientMessage): Promise<void> {
    if (this.switching) throw new Error("Der Ordner wird gerade gewechselt.");
    if ("folder" in message && message.folder !== undefined) {
      if (folderKey(message.folder) !== folderKey(this.runtime.runtimeContext.cwd)) return this.elsewhere(message, message.folder);
      return this.hub.handle({ ...message, folder: this.runtime.runtimeContext.cwd });
    }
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

  /** Betrifft einen Chat aus einem Projekt, das gerade nicht offen ist. */
  private async elsewhere(message: Extract<ClientMessage, { folder?: string }>, wanted: string): Promise<void> {
    const folder = (await this.deps.projects?.())?.find((known) => folderKey(known) === folderKey(wanted));
    if (!folder) throw new Error("Dieses Projekt ist nicht bekannt. Öffne es zuerst über die Ordnerauswahl.");
    if (message.type === "rename_session" || message.type === "delete_session") {
      // Ein anderes Programm schriebe seinen Stand sonst zurück, und Gelöschtes wäre wieder da
      const claim = await this.deps.hold?.(folder);
      if (claim && "url" in claim) throw new Error("Dieses Projekt ist in einem anderen Fenster offen. Ändere den Chat dort.");
      try { await (message.type === "rename_session" ? renameStoredSession(folder, message.id, cleanTitle(message.title)) : deleteStoredSession(folder, message.id)); }
      finally { await claim?.release(); }
      this.emit({ type: "sessions_changed" });
      return;
    }
    if (this.picking) throw new Error("Die Ordnerauswahl ist noch offen.");
    this.assertIdle();
    await this.change(folder);
    if (message.type === "open_session") await this.hub.handle({ type: "open_session", id: message.id });
  }

  /** Hält laufende Arbeit an und wartet kurz, damit nichts halb geschrieben zurückbleibt. */
  async close(): Promise<void> {
    await this.office.desk?.close();
    // Sonst bliebe die gerade entstehende Laufzeit offen
    for (let i = 0; i < 300 && this.switching; i += 1) await Bun.sleep(100);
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

  private assertIdle(): void {
    if (this.switching) throw new Error("Der Ordner wird gerade gewechselt.");
    if (this.hub.busy) throw new Error("Der Agent arbeitet noch.");
  }
  private emit(event: UiEvent): void { for (const listener of this.listeners) listener(event); }

  /** Ändert die Erweiterungen und lädt neu. Das Neuladen beendete Hintergrundbefehle, deshalb vorher prüfen. */
  private async apply(change: () => Promise<string>): Promise<string> {
    this.assertIdle();
    if ([...this.runtime.services.shells.values()].some((shell) => shell.exitCode === null)) throw new Error("Es läuft noch ein Hintergrundbefehl. Halte ihn zuerst an.");
    this.switching = true;
    try {
      const done = await change();
      return (await this.reload()) ? done : `${done.replace(/ jetzt da\.$/, " installiert.")} Wirkt nach dem nächsten Start.`;
    } finally { this.switching = false; }
  }

  /** Öffnet denselben Ordner neu, mit derselben Sitzung und denselben Rechten. false: Der alte Stand bleibt. */
  private async reload(): Promise<boolean> {
    const old = this.runtime;
    const { id, messages } = old.sessionStore.getState();
    const { permissionContext, config } = old.appStore.getState();
    try {
      await checkpointRuntime(old);
      await this.change(old.runtimeContext.cwd);
    } catch { /* ob gewechselt wurde, zeigt die Laufzeit */ }
    // change setzt die Sperre zurück, sie gilt aber bis zum Ende
    this.switching = true;
    if (this.runtime === old) return false;
    try {
      // Nach langer Pause beginnt die neue Laufzeit sonst eine neue Sitzung
      if (messages.length && this.runtime.sessionStore.getState().id !== id) await this.hub.handle({ type: "open_session", id });
      // Ein strengerer Modus darf nicht unbemerkt verloren gehen
      await this.hub.handle({ type: "set_mode", mode: permissionContext.mode });
      if (config.reasoning) await this.hub.handle({ type: "set_reasoning", value: config.reasoning });
    } catch (error) { this.notify(error instanceof Error ? error.message : String(error)); }
    this.emit({ type: "sessions_changed" });
    return true;
  }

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
      this.hub = createUiHub(next, this.deps.extensions);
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
