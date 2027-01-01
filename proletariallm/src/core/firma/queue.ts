import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { PlanEvent } from "@/core/plan/events";
import type { Workspace } from "./workspace";

export type JobStatus = "wartet" | "arbeitet" | "prueft" | "braucht_dich" | "zur_abnahme" | "gescheitert" | "angehalten" | "fertig";
export interface PlanRef { datei: string; titel: string; /** angesehene Fassung */ digest: string; /** alle Aufgaben bestanden */ fertig?: boolean; /** zu dieser Aufgabe gehört der Hinweis */ zurueck?: string }
export interface PlanStand { erledigt: number; gesamt: number; aufgabe?: string }
export interface NewJob { raum: string; agent: string; auftrag: string; id?: string; plan?: PlanRef; stand?: PlanStand }
/** runde: steigt, wenn die Arbeit zurückgeht. hinweis: was der Agent dabei wissen muss. bericht: Ergebnis der letzten Runde */
export interface JobDetails { status: JobStatus; agent: string; runde: number; workspace?: Workspace; /** Einrichtungsbefehl ist durchgelaufen */ eingerichtet?: boolean; hinweis?: string; bericht?: string; plan?: PlanRef; stand?: PlanStand }
export interface Job extends NewJob, JobDetails { id: string; createdAt: number }

const ACTIVE: ReadonlySet<JobStatus> = new Set(["arbeitet", "prueft", "braucht_dich"]);

export class JobQueue {
  private jobs: Job[] = [];
  private last: Promise<unknown> = Promise.resolve();

  constructor(private readonly file: string, public slots = 1) {}

  async load(): Promise<void> {
    const raw = await readFile(this.file, "utf8").catch((error: NodeJS.ErrnoException) => { if (error.code === "ENOENT") return "[]"; throw error; });
    let saved: unknown;
    try { saved = JSON.parse(raw); } catch { /* gleich gemeldet */ }
    if (!Array.isArray(saved)) throw new Error(`Aufträge nicht lesbar: ${this.file}`);
    // Nach einem Neustart läuft nichts mehr: nicht von selbst weitermachen
    this.jobs = (saved as Job[]).map((job) => ({ ...job, runde: job.runde ?? 1, ...(ACTIVE.has(job.status) ? { status: "angehalten" as const } : {}) }));
  }

  list(): Job[] { return this.jobs.map((job) => ({ ...job })); }

  add(job: NewJob): Promise<Job> {
    return this.change((jobs) => {
      if (!job.auftrag.trim()) throw new Error("Der Auftrag ist leer.");
      const added: Job = { ...job, id: job.id ?? crypto.randomUUID().slice(0, 8), status: "wartet", runde: 1, createdAt: Date.now() };
      jobs.push(added);
      return added;
    });
  }

  next(): Promise<Job | undefined> {
    return this.change((jobs) => {
      const active = jobs.filter((job) => ACTIVE.has(job.status));
      if (active.length >= this.slots) return undefined;
      const busy = new Set(active.map((job) => job.agent));
      const job = jobs.find((j) => j.status === "wartet" && !busy.has(j.agent));
      if (job) job.status = "arbeitet";
      return job;
    });
  }

  async setStatus(id: string, status: JobStatus): Promise<void> { await this.update(id, { status }); }

  async hold(id: string): Promise<void> { await this.changeIdle(id, { status: "angehalten" }); }

  async reassign(id: string, agent: string): Promise<void> { await this.changeIdle(id, { agent }); }

  /** Prüfen und Ändern in einem Schritt, damit next() nicht dazwischenkommt. */
  private changeIdle(id: string, details: Partial<JobDetails>): Promise<Job> {
    return this.change((jobs) => {
      const job = find(jobs, id);
      if (ACTIVE.has(job.status)) throw new Error("Halte den Auftrag zuerst an.");
      return Object.assign(job, details);
    });
  }

  /** Nennt ein Feld undefined, fällt es weg. */
  update(id: string, details: Partial<JobDetails>): Promise<Job> {
    return this.change((jobs) => Object.assign(find(jobs, id), details));
  }

  async remove(id: string): Promise<void> {
    await this.change((jobs) => jobs.splice(jobs.indexOf(find(jobs, id)), 1)[0]);
  }

  async moveToFront(id: string): Promise<void> {
    await this.change((jobs) => {
      const job = find(jobs, id);
      if (job.status !== "wartet") throw new Error("Nur wartende Aufträge lassen sich vorziehen.");
      jobs.splice(jobs.indexOf(job), 1);
      jobs.unshift(job);
      return job;
    });
  }

  /**
   * Änderungen laufen nacheinander auf einer Kopie und gelten erst, wenn sie gespeichert sind.
   * So vergeben zwei Abfragen nie denselben Platz, und ein Schreibfehler lässt alles beim Alten.
   */
  private change<T extends Job | undefined>(edit: (jobs: Job[]) => T): Promise<T> {
    const done = this.last.then(async () => {
      const jobs = this.list();
      const job = edit(jobs);
      if (!job) return job;
      await mkdir(dirname(this.file), { recursive: true });
      // Erst daneben, dann umbenennen: ein Absturz hinterlässt keine halbe Datei
      await writeFile(`${this.file}.tmp`, JSON.stringify(jobs, null, 2));
      await rename(`${this.file}.tmp`, this.file);
      this.jobs = jobs;
      return { ...job };
    });
    this.last = done.catch(() => undefined);
    return done;
  }
}

function find(jobs: Job[], id: string): Job {
  const job = jobs.find((j) => j.id === id);
  if (!job) throw new Error(`Auftrag nicht gefunden: ${id}`);
  return job;
}

/** Arbeitet der Auftrag noch die Aufgaben eines Plans ab? */
export const inPlan = (job: Pick<Job, "plan">): boolean => Boolean(job.plan && !job.plan.fertig);

/** Der Stand nach einem Ereignis. „start“ nennt nur die Aufgaben, die noch offen sind. */
export function nextStand(stand: PlanStand, event: PlanEvent): PlanStand {
  if (event.type === "start") return { ...stand, erledigt: stand.gesamt - event.tasks.length };
  if (event.type === "phase") return { ...stand, aufgabe: event.task };
  if (event.type === "done") return { ...stand, erledigt: stand.erledigt + 1 };
  return stand;
}
