import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

export type JobStatus = "wartet" | "arbeitet" | "prueft" | "braucht_dich" | "zur_abnahme" | "gescheitert" | "angehalten" | "fertig";
export interface NewJob { raum: string; agent: string; auftrag: string }
export interface Job extends NewJob { id: string; status: JobStatus; createdAt: number }

const ACTIVE: ReadonlySet<JobStatus> = new Set(["arbeitet", "prueft", "braucht_dich"]);

export class JobQueue {
  private jobs: Job[] = [];
  private saving: Promise<void> = Promise.resolve();

  constructor(private readonly file: string, public slots = 1) {}

  async load(): Promise<void> {
    const raw = await readFile(this.file, "utf8").catch((error: NodeJS.ErrnoException) => { if (error.code === "ENOENT") return "[]"; throw error; });
    // Nach einem Neustart läuft nichts mehr: nicht von selbst weitermachen
    this.jobs = (JSON.parse(raw) as Job[]).map((job) => (ACTIVE.has(job.status) ? { ...job, status: "angehalten" } : job));
  }

  list(): Job[] { return this.jobs.map((job) => ({ ...job })); }

  async add(job: NewJob): Promise<Job> {
    if (!job.auftrag.trim()) throw new Error("Der Auftrag ist leer.");
    const added: Job = { ...job, id: crypto.randomUUID().slice(0, 8), status: "wartet", createdAt: Date.now() };
    this.jobs.push(added);
    await this.save();
    return { ...added };
  }

  async next(): Promise<Job | undefined> {
    const active = this.jobs.filter((job) => ACTIVE.has(job.status));
    if (active.length >= this.slots) return undefined;
    const busy = new Set(active.map((job) => job.agent));
    const job = this.jobs.find((j) => j.status === "wartet" && !busy.has(j.agent));
    if (!job) return undefined;
    job.status = "arbeitet";
    await this.save();
    return { ...job };
  }

  async setStatus(id: string, status: JobStatus): Promise<void> {
    this.find(id).status = status;
    await this.save();
  }

  async moveToFront(id: string): Promise<void> {
    const job = this.find(id);
    if (job.status !== "wartet") throw new Error("Nur wartende Aufträge lassen sich vorziehen.");
    this.jobs = [job, ...this.jobs.filter((j) => j !== job)];
    await this.save();
  }

  private find(id: string): Job {
    const job = this.jobs.find((j) => j.id === id);
    if (!job) throw new Error(`Auftrag nicht gefunden: ${id}`);
    return job;
  }

  /** Nacheinander schreiben, erst daneben, dann umbenennen: ein Absturz hinterlässt keine halbe Datei. */
  private save(): Promise<void> {
    const text = JSON.stringify(this.jobs, null, 2);
    const write = async () => {
      await mkdir(dirname(this.file), { recursive: true });
      await writeFile(`${this.file}.tmp`, text);
      await rename(`${this.file}.tmp`, this.file);
    };
    const done = this.saving.then(write);
    this.saving = done.catch(() => undefined);
    return done;
  }
}
