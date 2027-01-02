import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { PlanOverview } from "@/core/plan/overview";
import { parsePlan } from "@/core/plan/parse";
import { committedTasks } from "@/core/plan/runner";
import { runProcess } from "@/runtime/tools/core/util";
import { LOCKSPECS } from "./integrate";
import type { WorkerEvent, WorkOrder } from "./protocol";
import { ACTIVE, type Job, type JobQueue, type PersonFolder, type PlanRef, type PlanStand } from "./queue";
import { sharedState } from "./share";
import type { Agent } from "./staff";
import { advance, createWorkspace, discardWorkspace, git, saveDiff, saveWorkspace, startFrom, type Workspace } from "./workspace";

export const SHARED = "Das gehört zu einem gemeinsamen Plan.";

type Tasks = PlanOverview["tasks"];
/** Was das Einholen eines Teils ergeben hat. text: warum es nicht im Sammelzweig liegt */
export interface Joined { ok?: true; text?: string; conflict?: true }
export interface Finish { outcome: "done" | "failed" | "stopped"; report: string; conflict?: true; /** wird erst beim Speichern gefragt: Ein Stopp während des Sicherns zählt */ halted(): boolean }
export interface FreshPlan { markdown: string; plan: PlanRef; gesamt: number; tasks: Tasks }

const MAX_HINT = 12_000;
const WHY = "Woran es zuletzt lag:\n";

/** Ein Plan, den sich ein Raum teilt: ein Sammelauftrag und je offener Aufgabe ein Teil. */
export class SharedPlans {
  /** Je Plan die Reihe derer, die den Sammelzweig einholen wollen */
  private readonly gates = new Map<string, Promise<void>>();

  constructor(private readonly queue: JobQueue, private readonly root: string, private readonly staff: () => Promise<Agent[]>) {}

  async create(projekt: string, base: { id: string; raum: string; auftrag: string; plan: PlanRef; stand: PlanStand }, tasks: Tasks): Promise<Job> {
    const top = await runProcess("git", ["-C", projekt, "rev-parse", "--show-toplevel"]);
    if (top.code !== 0) throw new Error("Dieser Projektordner ist kein Git-Repository.");
    // „plan“ ist keine Person: Der Sammelordner bleibt, wer auch geht
    const workspace = await createWorkspace({ repo: top.stdout.trim(), root: this.root, agent: "plan", job: base.id });
    try {
      const parts = tasks.filter((t) => !t.committed).map((task) => this.part(base, task));
      await this.queue.addAll([{ ...base, agent: "", geteilt: true, workspace, ordner: [] }, ...parts]);
    } catch (error) {
      await discardWorkspace(workspace).catch(() => undefined);
      throw error;
    }
    return this.job(base.id);
  }

  private part(collector: { id: string; raum: string; plan?: PlanRef }, task: Pick<Tasks[number], "id" | "title" | "braucht" | "files">) {
    const teil = { von: collector.id, aufgabe: task.id, titel: task.title, braucht: task.braucht, dateien: task.files };
    return { raum: collector.raum, agent: "", auftrag: `${task.id} ${task.title}`, teil, plan: collector.plan };
  }

  /** Der Sammelauftrag folgt seinen Teilen. Gehört in dieselbe Änderung wie die an den Teilen. */
  settle(jobs: Job[], von: string, staff: Agent[]): void {
    const collector = jobs.find((j) => j.id === von);
    if (!collector?.stand || !collector.plan || collector.status === "fertig") return;
    const parts = jobs.filter((j) => j.teil?.von === von);
    const { status, stand, bericht } = sharedState(parts, staff);
    // Gezählt werden alle Aufgaben des Plans, auch die schon vorher committeten
    const gesamt = collector.stand.gesamt;
    const erledigt = Math.max(0, gesamt - (stand.gesamt - stand.erledigt));
    Object.assign(collector, { status, bericht, stand: { ...stand, gesamt, erledigt }, ...(status === "zur_abnahme" ? { plan: { ...collector.plan, fertig: true } } : {}) });
  }

  private async change(von: string, action: (parts: Job[], collector: Job, jobs: Job[]) => void): Promise<void> {
    const staff = await this.staff();
    await this.queue.edit((jobs) => {
      const collector = jobs.find((j) => j.id === von);
      if (!collector) return;
      action(jobs.filter((j) => j.teil?.von === von), collector, jobs);
      this.settle(jobs, von, staff);
    });
  }

  /** Nach dem Neustart: Was schon im Sammelzweig liegt, wird nicht noch einmal gebaut. */
  async recover(): Promise<void> {
    for (const collector of this.queue.list().filter((j) => j.geteilt && j.status !== "fertig")) {
      const merged: string[] = [];
      for (const part of this.queue.list().filter((j) => j.teil?.von === collector.id && j.begonnen && j.status !== "fertig")) {
        // Ohne Ordner oder Plan bleibt es, wie es ist
        const text = await readFile(join(this.folder(part.id), `runde-${part.runde}.md`), "utf8").catch(() => "");
        const task = parsePlan(text).tasks.find((t) => t.id === part.teil!.aufgabe);
        const done = await committedTasks(collector.workspace!.path).catch(() => undefined);
        if (task && done?.(task)) merged.push(part.id);
      }
      await this.change(collector.id, (parts) => {
        for (const part of parts) if (merged.includes(part.id)) Object.assign(part, { status: "fertig", workspace: undefined, begonnen: false });
      });
    }
  }

  /** Der Ordner der Person für diesen Plan, bei einem neuen Teil auf dem Stand des Sammelzweigs. */
  async prepare(job: Job, agent: string): Promise<{ workspace: Workspace; eingerichtet: boolean; /** Stand der Lockdateien, für den jetzt eingerichtet würde */ lock: string; order: Pick<WorkOrder, "aufgabe" | "sammelzweig" | "teile"> }> {
    const collector = this.job(job.teil!.von);
    const collected = collector.workspace!;
    // Fehlt das Projekt nur kurz, sähe jeder Ordner kaputt aus: dann nichts anfassen
    if (!(await intact(collected.repo))) throw new Error(`Das Projekt ${collected.repo} ist gerade nicht erreichbar. Nichts wurde geändert. Gib den Plan zurück, sobald es wieder da ist.`);
    let folder = collector.ordner?.find((o) => o.agent === agent);
    if (folder && !(await intact(folder.path))) {
      // Etwa nach einem Löschen, das an einem gesperrten Ordner hängen blieb
      const held = this.parts(collector.id).find((p) => p.begonnen && p.workspace?.path === folder!.path);
      if (held) await this.setAsideFolder(held, folder);
      await this.remove(folder);
      await this.change(collector.id, (_, c) => { c.ordner = c.ordner?.filter((o) => o.agent !== agent); });
      folder = undefined;
    }
    let continues = Boolean(job.begonnen && folder && job.workspace?.path === folder.path);
    if (!folder) {
      const leftover = this.leftover(collector, agent);
      // Nach einem Absturz ist er angelegt, aber nicht vermerkt. Mit begonnener Arbeit bleibt er
      const held = this.parts(collector.id).find((p) => p.begonnen && p.workspace?.path === leftover.path);
      const keep = held && await intact(leftover.path);
      if (keep) continues = held.id === job.id;
      else {
        if (held && existsSync(leftover.path)) await this.setAsideFolder(held, leftover);
        await this.remove(leftover);
      }
      const workspace = keep ? leftover : await createWorkspace({ repo: collected.repo, root: this.root, agent, job: collector.id, from: collected.branch });
      folder = { agent, ...workspace };
      const added = folder;
      await this.change(collector.id, (_, c) => { c.ordner = [...(c.ordner ?? []), added]; });
    }
    const { repo, path, branch, target } = folder;
    const workspace = { repo, path, branch, target };
    // Ein halb gebautes Teil setzt ohne alles fort, sonst wäre die Arbeit weg
    if (!continues) {
      // Halbes in einem anderen Ordner, etwa von jemandem, den es nicht mehr gibt
      if (job.begonnen && job.workspace && job.workspace.path !== path && existsSync(job.workspace.path)) {
        await this.save(job).catch(() => this.setAsideFolder(job, job.workspace!));
      }
      await startFrom(workspace, collected.branch);
    }
    await this.queue.update(job.id, { workspace, begonnen: continues });
    // Maßgeblich ist der Ordner selbst: Eine andere Aufgabe kann eine neue Lockdatei gebracht haben
    const lock = await lockState(path);
    return {
      workspace,
      lock,
      eingerichtet: continues || folder.eingerichtet === lock,
      order: { aufgabe: job.teil!.aufgabe, sammelzweig: collected.branch, teile: this.parts(collector.id).map((p) => p.teil!.aufgabe) }
    };
  }

  /** Ab jetzt liegt Arbeit des Teils im Ordner. lock: Der Ordner wurde gerade für diesen Stand eingerichtet */
  begun(job: Job, lock?: string): Promise<void> {
    return this.change(job.teil!.von, (parts, collector) => {
      const part = parts.find((p) => p.id === job.id);
      if (!part) return;
      part.begonnen = true;
      if (lock) collector.ordner = collector.ordner?.map((o) => (o.agent === part.agent ? { ...o, eingerichtet: lock } : o));
    });
  }

  /** Ruft enter, sobald niemand sonst an diesem Plan einholt. Das Ergebnis gibt die Sperre wieder frei. */
  gate(plan: string, enter: () => void): () => void {
    let waiting = true;
    let release: () => void = () => undefined;
    const held = new Promise<void>((done) => { release = () => { waiting = false; done(); }; });
    const before = this.gates.get(plan) ?? Promise.resolve();
    this.gates.set(plan, before.then(() => held));
    void before.then(() => { if (waiting) enter(); });
    return release;
  }

  /** Nach „eingeholt“: den Sammelzweig vorrücken. */
  async joined(job: Job, event: Extract<WorkerEvent, { type: "eingeholt" }>, result: Joined): Promise<void> {
    if (!event.ok) {
      result.conflict = true;
      result.text = event.text ?? "Das Zusammenführen ist fehlgeschlagen.";
      return;
    }
    const branch = this.job(job.id).workspace!.branch;
    if (await advance(this.job(job.teil!.von).workspace!, branch).catch(() => false)) result.ok = true;
    else result.text = `Programmfehler: Der Sammelzweig ließ sich nicht vorrücken. Er bleibt unverändert, die Arbeit liegt in ${this.diffFile(this.job(job.id))}.`;
  }

  /** Das Ende eines Laufs an einem Teil. */
  async finish(id: string, { outcome, report, conflict, halted }: Finish): Promise<void> {
    const job = this.job(id);
    const von = job.teil!.von;
    // Angehalten wird erst hier gefragt, im selben Schritt wie die Änderung
    const set = (details: Partial<Job>) => this.change(von, (parts) => { Object.assign(parts.find((p) => p.id === id)!, { bericht: report }, details, halted() && details.status !== "fertig" ? { status: "angehalten" } : {}); });
    if (outcome === "done") return set({ status: "fertig", workspace: undefined, begonnen: false, hinweis: undefined });
    if (halted() || outcome === "stopped") return set({ status: "angehalten" });
    // Erst sichern, dann ist der Ordner frei. Klappt das nicht, bleibt er dem Teil
    let diff = "";
    if (job.begonnen && job.workspace) {
      try { diff = await this.save(job); }
      catch (error) { return set({ status: "gescheitert", bericht: `${report}\nDie Arbeit ließ sich nicht sichern: ${error instanceof Error ? error.message : String(error)}` }); }
    }
    const free = { workspace: undefined, begonnen: false };
    if (!conflict || job.neustarts) return set({ status: "gescheitert", ...free });
    // Beim ersten Mal neu auf dem heutigen Stand, bei derselben Person
    const why = `${WHY}${report}`;
    // Als Aufgabe des Plans bekommt er die alte Lösung mit der Rückmeldung, ein Nachbesserungsteil hat nur den Hinweis
    const old = job.plan?.fertig && diff ? `\nSo sah die alte Lösung aus:\n${diff}` : "";
    const hinweis = [job.hinweis?.split(WHY)[0].trim(), `${why}${old}`].filter(Boolean).join("\n\n").slice(0, MAX_HINT);
    await set({ status: "wartet", runde: job.runde + 1, neustarts: 1, hinweis, ...free });
  }

  /** Alles, was das Teil gegenüber dem Sammelzweig geändert hat, als Datei; liefert ihren Text. */
  private async save(job: Job): Promise<string> {
    // In einem kaputten Ordner träfe git womöglich ein fremdes Repository darüber
    if (!(await intact(job.workspace!.path))) throw new Error(`${job.workspace!.path} ist kein Arbeitsordner mehr.`);
    const file = this.diffFile(job);
    await mkdir(this.folder(job.id), { recursive: true });
    await saveWorkspace(job.workspace!, `Zwischenstand ${job.id}.${job.runde}`);
    await saveDiff(job.workspace!, file);
    return readFile(file, "utf8");
  }

  /** Ließ sich Halbes nicht sichern, wird der Ordner nie gelöscht, sondern umbenannt. Wirft mit dem neuen Ort. */
  private async setAsideFolder(job: Job, folder: Workspace): Promise<never> {
    const mark = `gerettet-${Date.now()}`;
    const aside = `${folder.path}-${mark}`;
    await rename(folder.path, aside).catch((error: unknown) => {
      throw new Error(`Der Ordner ${folder.path} mit halber Arbeit lässt sich nicht zur Seite legen, vermutlich läuft dort noch ein Prozess. Beende ihn und gib den Plan zurück. (${error instanceof Error ? error.message : String(error)})`);
    });
    // Auch die Commits darin bleiben
    await git(folder.repo, "worktree", "prune");
    await git(folder.repo, "branch", "-m", folder.branch, `${folder.branch}-${mark}`).catch(() => undefined);
    await this.change(job.teil!.von, (parts, collector) => {
      for (const part of parts) if (part.workspace?.path === folder.path) Object.assign(part, { workspace: undefined, begonnen: false });
      collector.ordner = collector.ordner?.filter((o) => o.path !== folder.path);
    });
    throw new Error(`Die halbe Arbeit ließ sich nicht sichern. Der Ordner liegt jetzt in ${aside}. Gib den Plan zurück.`);
  }

  /** Nach einer Änderung am Team kann ein Plan weiterlaufen oder festhängen. */
  async settleAll(): Promise<void> {
    for (const collector of this.queue.list().filter((j) => j.geteilt && j.status !== "fertig")) await this.change(collector.id, () => undefined);
  }

  /** halt beendet den Lauf eines Teils, das gerade arbeitet. */
  stop(von: string, halt: (id: string) => void): Promise<void> {
    return this.change(von, (parts, collector) => {
      for (const part of parts) {
        if (ACTIVE.has(part.status)) halt(part.id);
        else if (part.status === "wartet") part.status = "angehalten";
      }
      if (collector.status === "wartet") collector.status = "angehalten";
    });
  }

  resume(von: string): Promise<void> {
    return this.change(von, (parts) => { for (const part of parts) if (part.status === "angehalten") part.status = "wartet"; });
  }

  async moveToFront(von: string): Promise<void> {
    await this.queue.edit((jobs) => {
      if (jobs.find((j) => j.id === von)?.status !== "wartet") throw new Error("Nur wartende Aufträge lassen sich vorziehen.");
      const mine = jobs.filter((j) => j.id === von || j.teil?.von === von);
      const rest = jobs.filter((j) => !mine.includes(j));
      jobs.splice(0, jobs.length, ...mine, ...rest);
    });
  }

  /** Nach „zur Abnahme“ eine Nachbesserung als eigenes Teil, sonst laufen die gescheiterten noch einmal. */
  async sendBack(job: Job, text: string, fresh?: FreshPlan): Promise<void> {
    if (job.status === "zur_abnahme") {
      await this.change(job.id, (_, collector, jobs) => {
        const part = this.part(collector, { id: "A1", title: "Nachbessern", braucht: [], files: [] });
        jobs.push({ ...part, hinweis: text, id: crypto.randomUUID().slice(0, 8), status: "wartet", runde: 1, createdAt: Date.now() });
        Object.assign(collector, { hinweis: text, runde: collector.runde + 1 });
      });
      return;
    }
    const failed = this.parts(job.id).filter((p) => p.status === "gescheitert");
    if (!failed.length && !fresh) throw new Error("Keine Aufgabe ist gescheitert. Setze den Plan fort.");
    // Was ein gestrichener Teil schon gebaut hat, bleibt als Datei
    const dropped = fresh ? this.parts(job.id).filter((p) => p.status !== "fertig" && !fresh.tasks.some((t) => t.id === p.teil!.aufgabe)) : [];
    for (const part of dropped) if (part.begonnen && part.workspace) await this.save(part);
    // Ließ sich Halbes nicht sichern, wird es jetzt nachgeholt. Klappt es wieder nicht, geht es dort weiter
    const saved = new Set<string>();
    for (const part of failed) if (part.begonnen && part.workspace) await this.save(part).then(() => saved.add(part.id), () => undefined);
    if (fresh) await writeFile(join(this.folder(job.id), "plan.md"), fresh.markdown);
    await this.change(job.id, (parts, collector, jobs) => {
      for (const part of parts) {
        if (part.status !== "gescheitert") continue;
        const why = `${WHY}${part.bericht ?? ""}`.slice(0, MAX_HINT / 2);
        const before = text || (part.hinweis ?? "").split(WHY)[0].trim();
        if (saved.has(part.id)) Object.assign(part, { workspace: undefined, begonnen: false });
        Object.assign(part, { status: "wartet", runde: part.runde + 1, neustarts: undefined, hinweis: [before.slice(0, MAX_HINT - why.length - 2), why].filter(Boolean).join("\n\n") });
      }
      if (!fresh) return;
      // Ohne gescheitertes Teil gilt der Text den angehaltenen
      if (!failed.length) {
        for (const part of parts) {
          if (part.status === "angehalten") Object.assign(part, { status: "wartet", hinweis: [part.hinweis, text].filter(Boolean).join("\n\n").slice(0, MAX_HINT) || undefined });
        }
      }
      collector.plan = { ...fresh.plan };
      collector.stand = { ...collector.stand!, gesamt: fresh.gesamt };
      for (const part of dropped) jobs.splice(jobs.findIndex((j) => j.id === part.id), 1);
      for (const task of fresh.tasks) {
        const part = jobs.find((j) => j.teil?.von === job.id && j.teil.aufgabe === task.id);
        if (part && part.status !== "fertig") Object.assign(part, { teil: this.part(collector, task).teil, plan: collector.plan });
        else if (!part && !task.committed) jobs.push({ ...this.part(collector, task), id: crypto.randomUUID().slice(0, 8), status: "wartet", runde: 1, createdAt: Date.now() });
      }
    });
  }

  /** Nach der Abnahme fallen Teile und Personenordner weg. Liefert, was sich nicht löschen ließ. */
  async cleanUp(von: string): Promise<string> {
    const left: string[] = [];
    for (const folder of await this.folders(this.job(von))) await discardWorkspace(folder).catch(() => { left.push(folder.path); });
    await this.queue.edit((jobs) => {
      for (const part of jobs.filter((j) => j.teil?.von === von)) jobs.splice(jobs.indexOf(part), 1);
      const collector = jobs.find((j) => j.id === von);
      if (collector) collector.ordner = [];
    });
    return left.join(", ");
  }

  async discard(collector: Job): Promise<void> {
    const drop = () => this.queue.edit((jobs) => {
      for (const job of jobs.filter((j) => j.id === collector.id || j.teil?.von === collector.id)) jobs.splice(jobs.indexOf(job), 1);
    });
    // Schon abgenommen: Ordner und Sammelzweig sind längst weg
    if (!collector.workspace) return drop();
    // Zuerst alles anhalten, sonst startet ein Teil während des Aufräumens
    await this.queue.edit((jobs) => {
      const mine = jobs.filter((j) => j.id === collector.id || j.teil?.von === collector.id);
      if (mine.some((j) => j.teil && ACTIVE.has(j.status))) throw new Error("Halte den Auftrag zuerst an.");
      for (const job of mine) job.status = "angehalten";
    });
    for (const folder of await this.folders(this.job(collector.id))) await discardWorkspace(folder);
    await discardWorkspace(collector.workspace);
    await drop();
  }

  /** Eine Person geht: Ihre Teile warten auf jemanden, ihre Ordner verschwinden. Offenes bleibt als Datei. */
  async release(agent: string, nach?: string): Promise<void> {
    for (const collector of this.queue.list().filter((j) => j.geteilt && j.status !== "fertig")) {
      const held = this.parts(collector.id).filter((p) => p.agent === agent);
      // Unter einem laufenden Prozess wird kein Ordner weggeräumt
      if (held.some((p) => ACTIVE.has(p.status))) continue;
      const mine = held.filter((p) => p.status !== "fertig");
      const folder: PersonFolder | undefined = collector.ordner?.find((o) => o.agent === agent);
      const saved = mine.filter((p) => p.begonnen && p.workspace);
      for (const part of saved) await this.save(part);
      // Gesichert ist gesichert: Scheitert das Löschen, hängt kein Teil an einem halben Ordner
      if (saved.length) {
        await this.change(collector.id, (parts) => {
          for (const part of parts) if (saved.some((s) => s.id === part.id)) Object.assign(part, { workspace: undefined, begonnen: false, runde: part.runde + 1 });
        });
      }
      if (folder) await discardWorkspace(folder);
      if (!mine.length && !folder) continue;
      await this.change(collector.id, (parts, c) => {
        for (const part of parts) if (mine.some((m) => m.id === part.id)) Object.assign(part, { agent: nach ?? "", workspace: undefined, begonnen: false });
        c.ordner = c.ordner?.filter((o) => o.agent !== agent);
      });
    }
  }

  /** So heißt der Ordner einer Person für diesen Plan, ob vermerkt oder nicht. */
  private leftover(collector: Job, agent: string): Workspace {
    const { repo, branch } = collector.workspace!;
    return { repo, path: join(this.root, "workspaces", agent, collector.id), branch: `firma/${agent}/${collector.id}`, target: branch };
  }

  /** Alle Personenordner des Plans, auch die nach einem Absturz nicht vermerkten. */
  private async folders(collector: Job): Promise<Workspace[]> {
    const known: Workspace[] = collector.ordner ?? [];
    const out = await git(collector.workspace!.repo, "branch", "--list", "--format=%(refname:short)", `firma/*/${collector.id}`);
    const others = out.split("\n").filter(Boolean).map((branch) => branch.split("/")[1])
      .filter((agent) => agent !== "plan" && !known.some((f) => f.branch === `firma/${agent}/${collector.id}`));
    return [...known, ...others.map((agent) => this.leftover(collector, agent))];
  }

  private async remove(folder: Workspace): Promise<void> {
    await discardWorkspace(folder).catch((error: unknown) => {
      throw new Error(`Der Ordner ${folder.path} lässt sich noch nicht löschen, vermutlich läuft dort noch ein Prozess. Beende ihn und gib den Plan zurück. (${error instanceof Error ? error.message : String(error)})`);
    });
  }

  private diffFile(job: Job): string { return join(this.folder(job.id), `runde-${job.runde}.diff`); }
  private parts(von: string): Job[] { return this.queue.list().filter((j) => j.teil?.von === von); }
  private folder(id: string): string { return join(this.root, "auftraege", id); }
  private job(id: string): Job {
    const job = this.queue.list().find((j) => j.id === id);
    if (!job) throw new Error("Diesen Auftrag gibt es nicht mehr.");
    return job;
  }
}

/** Noch ein gültiger Arbeitsordner? Nach halbem Löschen fehlt .git oder der Eintrag im Repo. */
const intact = async (path: string): Promise<boolean> => existsSync(join(path, ".git")) && git(path, "rev-parse", "--git-dir").then(() => true, () => false);

/** Ändert sich eine Lockdatei im Ordner, wird neu eingerichtet. */
async function lockState(folder: string): Promise<string> {
  const hash = createHash("sha256");
  // Alle versionierten, auch in Unterordnern
  for (const name of (await git(folder, "ls-files", "-z", "--", ...LOCKSPECS)).split("\0").filter(Boolean)) {
    hash.update(name).update(await readFile(join(folder, name)).catch(() => ""));
  }
  return hash.digest("hex");
}
