import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { PlanOverview } from "@/core/plan/overview";
import { parsePlan } from "@/core/plan/parse";
import { committedTasks } from "@/core/plan/runner";
import { runProcess } from "@/runtime/tools/core/util";
import type { WorkerEvent, WorkOrder } from "./protocol";
import { ACTIVE, type Job, type JobQueue, type PersonFolder, type PlanRef, type PlanStand } from "./queue";
import { sharedState } from "./share";
import { advance, createWorkspace, discardWorkspace, saveDiff, saveWorkspace, startFrom, type Workspace } from "./workspace";

export const SHARED = "Das gehört zu einem gemeinsamen Plan.";

type Tasks = PlanOverview["tasks"];
/** Was das Einholen eines Teils ergeben hat. text: warum es nicht im Sammelzweig liegt */
export interface Joined { ok?: true; text?: string; conflict?: true }
export interface Finish { outcome: "done" | "failed" | "stopped"; report: string; conflict?: true; halted: boolean }
export interface FreshPlan { markdown: string; plan: PlanRef; gesamt: number; tasks: Tasks }

const MAX_HINT = 12_000;
const LOCKFILES = ["bun.lock", "package-lock.json", "pnpm-lock.yaml", "yarn.lock", "uv.lock", "Cargo.lock"];

/** Ein Plan, den sich ein Raum teilt: ein Sammelauftrag und je offener Aufgabe ein Teil. */
export class SharedPlans {
  /** Je Plan die Reihe derer, die den Sammelzweig einholen wollen */
  private readonly gates = new Map<string, Promise<void>>();

  constructor(private readonly queue: JobQueue, private readonly root: string) {}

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
  settle(jobs: Job[], von: string): void {
    const collector = jobs.find((j) => j.id === von);
    if (!collector?.stand || !collector.plan || collector.status === "fertig") return;
    const parts = jobs.filter((j) => j.teil?.von === von);
    const { status, stand, bericht } = sharedState(parts);
    // Gezählt werden alle Aufgaben des Plans, auch die schon vorher committeten
    const gesamt = collector.stand.gesamt;
    const erledigt = Math.max(0, gesamt - (stand.gesamt - stand.erledigt));
    Object.assign(collector, { status, bericht, stand: { ...stand, gesamt, erledigt }, ...(status === "zur_abnahme" ? { plan: { ...collector.plan, fertig: true } } : {}) });
  }

  private change(von: string, action: (parts: Job[], collector: Job, jobs: Job[]) => void): Promise<void> {
    return this.queue.edit((jobs) => {
      const collector = jobs.find((j) => j.id === von);
      if (!collector) return;
      action(jobs.filter((j) => j.teil?.von === von), collector, jobs);
      this.settle(jobs, von);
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
    let folder = collector.ordner?.find((o) => o.agent === agent);
    if (!folder) {
      folder = { agent, ...await createWorkspace({ repo: collected.repo, root: this.root, agent, job: collector.id, from: collected.branch }) };
      const added = folder;
      await this.change(collector.id, (_, c) => { c.ordner = [...(c.ordner ?? []), added]; });
    }
    const { repo, path, branch, target } = folder;
    const workspace = { repo, path, branch, target };
    // Ein halb gebautes Teil setzt ohne alles fort, sonst wäre die Arbeit weg
    if (!job.begonnen) await startFrom(workspace, collected.branch);
    await this.queue.update(job.id, { workspace });
    const lock = await lockState(repo);
    return {
      workspace,
      lock,
      eingerichtet: Boolean(job.begonnen) || folder.eingerichtet === lock,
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
    else result.text = `Programmfehler: Der Sammelzweig ließ sich nicht vorrücken. Er bleibt unverändert, die Arbeit liegt im Branch ${branch}.`;
  }

  /** Das Ende eines Laufs an einem Teil. */
  async finish(id: string, { outcome, report, conflict, halted }: Finish): Promise<void> {
    const job = this.job(id);
    const von = job.teil!.von;
    const set = (details: Partial<Job>) => this.change(von, (parts) => { Object.assign(parts.find((p) => p.id === id)!, { bericht: report }, details); });
    if (outcome === "done") return set({ status: "fertig", workspace: undefined, begonnen: false, hinweis: undefined });
    if (halted || outcome === "stopped") return set({ status: "angehalten" });
    // Erst sichern, dann ist der Ordner frei. Klappt das nicht, bleibt er dem Teil
    let diff = "";
    if (job.begonnen && job.workspace) {
      try { diff = await this.save(job); }
      catch (error) { return set({ status: "gescheitert", bericht: `${report}\nDie Arbeit ließ sich nicht sichern: ${error instanceof Error ? error.message : String(error)}` }); }
    }
    const free = { workspace: undefined, begonnen: false };
    if (!conflict || job.neustarts) return set({ status: "gescheitert", ...free });
    // Beim ersten Mal neu auf dem heutigen Stand, bei derselben Person
    const why = `Woran es zuletzt lag:\n${report}`;
    // Als Aufgabe des Plans bekommt er die alte Lösung mit der Rückmeldung, ein Nachbesserungsteil hat nur den Hinweis
    const old = job.plan?.fertig && diff ? `\nSo sah die alte Lösung aus:\n${diff}` : "";
    const hinweis = [job.hinweis?.split("Woran es zuletzt lag:\n")[0].trim(), `${why}${old}`].filter(Boolean).join("\n\n").slice(0, MAX_HINT);
    await set({ status: "wartet", runde: job.runde + 1, neustarts: 1, hinweis, ...free });
  }

  /** Alles, was das Teil gegenüber dem Sammelzweig geändert hat, als Datei; liefert ihren Text. */
  private async save(job: Job): Promise<string> {
    const file = join(this.folder(job.id), `runde-${job.runde}.diff`);
    await mkdir(this.folder(job.id), { recursive: true });
    await saveWorkspace(job.workspace!, `Zwischenstand ${job.id}.${job.runde}`);
    await saveDiff(job.workspace!, file);
    return readFile(file, "utf8");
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
    if (fresh) await writeFile(join(this.folder(job.id), "plan.md"), fresh.markdown);
    await this.change(job.id, (parts, collector, jobs) => {
      for (const part of parts) {
        if (part.status !== "gescheitert") continue;
        const why = `Woran es zuletzt lag:\n${part.bericht ?? ""}`.slice(0, MAX_HINT / 2);
        const before = text || (part.hinweis ?? "").split("Woran es zuletzt lag:\n")[0].trim();
        Object.assign(part, { status: "wartet", runde: part.runde + 1, neustarts: undefined, hinweis: [before.slice(0, MAX_HINT - why.length - 2), why].filter(Boolean).join("\n\n") });
      }
      if (!fresh) return;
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
    for (const folder of this.job(von).ordner ?? []) await discardWorkspace(folder).catch(() => { left.push(folder.path); });
    await this.queue.edit((jobs) => {
      for (const part of jobs.filter((j) => j.teil?.von === von)) jobs.splice(jobs.indexOf(part), 1);
      const collector = jobs.find((j) => j.id === von);
      if (collector) collector.ordner = [];
    });
    return left.join(", ");
  }

  async discard(collector: Job): Promise<void> {
    // Zuerst alles anhalten, sonst startet ein Teil während des Aufräumens
    await this.queue.edit((jobs) => {
      const mine = jobs.filter((j) => j.id === collector.id || j.teil?.von === collector.id);
      if (mine.some((j) => j.teil && ACTIVE.has(j.status))) throw new Error("Halte den Auftrag zuerst an.");
      for (const job of mine) job.status = "angehalten";
    });
    for (const folder of this.job(collector.id).ordner ?? []) await discardWorkspace(folder);
    if (collector.workspace) await discardWorkspace(collector.workspace);
    await this.queue.edit((jobs) => {
      for (const job of jobs.filter((j) => j.id === collector.id || j.teil?.von === collector.id)) jobs.splice(jobs.indexOf(job), 1);
    });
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
      if (folder) await discardWorkspace(folder);
      if (!mine.length && !folder) continue;
      await this.change(collector.id, (parts, c) => {
        for (const part of parts) {
          if (!mine.some((m) => m.id === part.id)) continue;
          Object.assign(part, { agent: nach ?? "", workspace: undefined, begonnen: false, runde: part.runde + (saved.some((s) => s.id === part.id) ? 1 : 0) });
        }
        c.ordner = c.ordner?.filter((o) => o.agent !== agent);
      });
    }
  }

  private parts(von: string): Job[] { return this.queue.list().filter((j) => j.teil?.von === von); }
  private folder(id: string): string { return join(this.root, "auftraege", id); }
  private job(id: string): Job {
    const job = this.queue.list().find((j) => j.id === id);
    if (!job) throw new Error("Diesen Auftrag gibt es nicht mehr.");
    return job;
  }
}

/** Ändert sich eine Lockdatei im Hauptordner, wird neu eingerichtet. */
async function lockState(projekt: string): Promise<string> {
  const hash = createHash("sha256");
  for (const name of LOCKFILES) hash.update(await readFile(join(projekt, name)).catch(() => ""));
  return hash.digest("hex");
}
