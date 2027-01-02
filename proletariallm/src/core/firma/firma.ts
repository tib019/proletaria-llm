import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { folderKey } from "@/client/desktop/instance";
import { runProcess } from "@/runtime/tools/core/util";
import { inspectPlan, listPlans, planDigest, type PlanOverview, type PlanSummary } from "@/core/plan/overview";
import { proposeAgent, proposeFirm, type Ask } from "./ask";
import { lockFile } from "./lock";
import { orderPlan, roomPlan } from "./order";
import { diffFirmPlan, parseFirmPlan, type FirmDiff, type FirmPlan, type Room } from "./plan";
import type { StartWorker, Worker } from "./process";
import { ProjectSetups, type ProjectSetup } from "./projects";
import type { WorkerEvent, WorkOrder } from "./protocol";
import { ACTIVE, inPlan, JobQueue, nextStand, type Job, type PlanRef, type PlanStand } from "./queue";
import { missingStaff, roleDescription } from "./roles";
import { pickFor } from "./share";
import { SHARED, SharedPlans, type Joined } from "./shared-plans";
import { Staff, summarize, type Agent, type NewAgent, type RecordSummary } from "./staff";
import { acceptWorkspace, createWorkspace, discardWorkspace, saveDiff, saveWorkspace, setAside, workspaceDiff } from "./workspace";

/** Was mit den Leuten eines wegfallenden Raums geschieht: Kennung eines anderen Raums oder „entlassen“ */
export type Moves = Record<string, string>;
export interface Proposal { plan: FirmPlan; diff: FirmDiff; /** wegfallende Räume, in denen noch jemand sitzt */ besetzt: string[] }
export interface AgentView extends Agent { akte: RecordSummary; einwaende: string[] }
export interface FirmaView {
  firma: FirmPlan | null;
  agenten: AgentView[];
  auftraege: Job[];
  /** Einstellungen je Projekt, das in einem Raum vorkommt */
  projekte: Record<string, ProjectSetup>;
  bekannt: string[];
  vorschlag: Proposal | null;
  bewerbung: NewAgent | null;
  /** Das Modell überlegt gerade einen Vorschlag */
  denkt: boolean;
  pausiert: boolean;
  /** So viele Aufträge laufen höchstens gleichzeitig */
  plaetze: number;
}

export interface FirmaDeps {
  root: string;
  /** nur für Tests: statt ~/.proletaria */
  home?: string;
  projects(): Promise<string[]>;
  /** fragt bei Bedarf den Nutzer */
  trusted(folder: string): Promise<boolean>;
  ask: Ask;
  start: StartWorker;
  /** So viele Aufträge dürfen gleichzeitig laufen, Standard 1 */
  slots?: number;
  /** Ist das Modell frei, also kein Chat, Plan oder Entwurf bei der Arbeit? */
  free(): boolean;
  changed(): void;
  /** Verlauf eines Auftrags */
  live(job: Job, agent: Agent, event: WorkerEvent): void;
}

const MAX_HINT = 12_000;
const FAILURE = "Woran es zuletzt lag:\n";
const UNTRUSTED = "Du hast diesem Projektordner nicht vertraut, deshalb bleibt der Raum geschlossen.";
const REASONS = {
  offene_aenderungen: "Im Projekt oder im Workspace liegen nicht committete Änderungen. Committe sie zuerst oder lege sie beiseite.",
  anderer_branch: "Im Projekt ist gerade ein anderer Branch ausgecheckt als zu Beginn des Auftrags.",
  datei_im_weg: "Im Projekt liegt eine nicht versionierte Datei, die dabei überschrieben würde, zum Beispiel eine .env."
};

/** Eine Ebene über den Projekten. Alles, was hier „arbeitet“ heißt, ist ein echter Prozess. */
export class Firma {
  private readonly staff: Staff;
  private readonly queue: JobQueue;
  private readonly setups: ProjectSetups;
  private readonly shared: SharedPlans;
  private plan: FirmPlan | null = null;
  private proposal: Proposal | null = null;
  private candidate: NewAgent | null = null;
  private thinking = false;
  private paused = false;
  /** Gerade ändert ein Klick das Team */
  private staffing = false;
  private closing = false;
  /** Wie viele kick() gerade einen Auftrag aus der Warteschlange holen */
  private picking = 0;
  /** Laufende Vergaben; eine Änderung am Team wartet sie ab */
  private readonly picks = new Set<Promise<unknown>>();
  private readonly workers = new Map<string, Worker>();
  private readonly running = new Set<Promise<void>>();
  /** Aufträge, an denen gerade ein Klick arbeitet */
  private readonly locked = new Set<string>();
  /** Pläne, die gerade übergeben werden: Ein Doppelklick gibt keinen zweimal */
  private readonly assigning = new Set<string>();
  /** Angehalten, bevor es einen Prozess gab */
  private readonly halted = new Set<string>();

  constructor(private readonly deps: FirmaDeps) {
    this.staff = new Staff(deps.root);
    this.queue = new JobQueue(join(deps.root, "auftraege.json"), deps.slots);
    this.setups = new ProjectSetups(join(deps.root, "projekte.json"));
    this.shared = new SharedPlans(this.queue, deps.root, () => this.staff.list());
  }

  async load(): Promise<void> {
    await this.queue.load();
    await this.shared.recover();
    const text = await readFile(this.file, "utf8").catch((error: NodeJS.ErrnoException) => { if (error.code === "ENOENT") return ""; throw error; });
    if (text) this.plan = JSON.parse(text) as FirmPlan;
    // Nach dem Start soll niemand ungefragt die Grafikkarte belegen
    this.paused = this.queue.list().some((job) => job.status === "wartet");
  }

  /** Belegt die Firma gerade das Modell? */
  get busy(): boolean { return this.thinking || this.picking > 0 || this.queue.list().some((job) => ACTIVE.has(job.status)); }

  async view(): Promise<FirmaView> {
    const agenten = await Promise.all((await this.staff.list()).map(async (agent) => {
      const records = await this.staff.records(agent.id);
      return { ...agent, akte: summarize(records), einwaende: records.flatMap((r) => r.einwaende).slice(-5) };
    }));
    const folders = [...new Set((this.plan?.raeume ?? []).flatMap((room) => (room.projekt ? [room.projekt] : [])))];
    const projekte = Object.fromEntries(await Promise.all(folders.map(async (folder) => [folder, await this.setups.get(folder)] as const)));
    return { firma: this.plan, agenten, auftraege: this.queue.list(), projekte, bekannt: await this.deps.projects(), vorschlag: this.proposal, bewerbung: this.candidate, denkt: this.thinking, pausiert: this.paused, plaetze: this.queue.slots };
  }

  // --- Einrichten

  async propose(wunsch: string): Promise<void> {
    if (!wunsch.trim()) throw new Error("Beschreibe zuerst, wie die Firma aussehen soll.");
    await this.think(async () => {
      const plan = await proposeFirm(this.deps.ask, { wunsch, current: this.plan ?? undefined, projects: await this.deps.projects() });
      this.proposal = await this.compare(plan);
    });
  }

  dropProposal(): void { this.proposal = null; this.candidate = null; this.deps.changed(); }

  /** projekte: Auswahl des Nutzers je Raum, wo das Modell keines erkannt hat */
  adopt(projekte: Record<string, string>, umzug: Moves): Promise<void> { return this.changeStaff(() => this.rebuild(projekte, umzug)); }

  private async rebuild(projekte: Record<string, string>, umzug: Moves): Promise<void> {
    if (!this.proposal) throw new Error("Es gibt keinen Vorschlag mehr.");
    const chosen = { ...this.proposal.plan, raeume: this.proposal.plan.raeume.map((room) => (projekte[room.id] ? { ...room, projekt: projekte[room.id] } : room)) };
    const { plan, errors } = parseFirmPlan(chosen, await this.deps.projects());
    if (!plan) throw new Error(errors.join("\n"));
    const { besetzt } = await this.compare(plan);
    const staff = await this.staff.list();
    const target = (room: string) => plan.raeume.find((r) => r.id === umzug[room] && r.art === "workspace");
    for (const room of besetzt) if (umzug[room] !== "entlassen" && !target(room)) throw new Error(`Wohin mit den Leuten aus ${this.room(room)?.name ?? room}?`);
    // Offene Arbeit hängt am Projekt des Raums
    for (const old of this.plan?.raeume ?? []) {
      const next = plan.raeume.find((r) => r.id === old.id);
      if (next && next.projekt === old.projekt) continue;
      if (this.open().some((job) => job.raum === old.id)) throw new Error(`Im Raum ${old.name} ist noch Arbeit offen. Nimm sie erst ab oder verwirf sie.`);
    }
    // Der Plan gilt erst, wenn das Team dazu passt: So gelingt nach einem Fehler der zweite Versuch
    for (const agent of staff.filter((a) => besetzt.includes(a.raum))) {
      // Teile eines gemeinsamen Plans bleiben in ihrem Raum
      await this.shared.release(agent.id);
      if (umzug[agent.raum] === "entlassen") await this.staff.fire(agent.id);
      else await this.staff.move(agent.id, umzug[agent.raum]);
    }
    for (const person of missingStaff(plan, await this.staff.list())) await this.staff.hire(person);
    await this.save(plan);
    this.proposal = null;
  }

  async setUpProject(folder: string, setup: ProjectSetup): Promise<void> {
    if (!this.plan?.raeume.some((room) => room.projekt === folder)) throw new Error("Dieses Projekt gehört zu keinem Raum.");
    await this.setups.set(folder, setup);
    this.deps.changed();
  }

  // --- Pläne

  async plans(projekt: string): Promise<PlanSummary[]> {
    if (!this.plan?.raeume.some((room) => room.projekt && folderKey(room.projekt) === folderKey(projekt))) throw new Error("Dieses Projekt gehört zu keinem Raum.");
    return listPlans(projekt);
  }

  async planOverview(projekt: string, datei: string): Promise<PlanOverview> {
    if (!this.plan?.raeume.some((room) => room.projekt && folderKey(room.projekt) === folderKey(projekt))) throw new Error("Dieses Projekt gehört zu keinem Raum.");
    return inspectPlan(projekt, datei);
  }

  // --- Leute

  async search(satz: string): Promise<void> {
    if (!satz.trim()) throw new Error("Beschreibe, wen du suchst.");
    const raeume = this.workrooms();
    await this.think(async () => {
      this.candidate = await proposeAgent(this.deps.ask, { satz, raeume, namen: (await this.staff.list()).map((agent) => agent.name) });
    });
  }

  hire(person: NewAgent): Promise<void> { return this.changeStaff(() => this.employ(person)); }

  private async employ(person: NewAgent): Promise<void> {
    if (!this.workrooms().some((room) => room.id === person.raum)) throw new Error("Diesen Raum gibt es nicht.");
    const name = person.name.trim();
    if (!name) throw new Error("Gib der Person einen Namen.");
    const same = (other: string) => other.toLocaleLowerCase("de") === name.toLocaleLowerCase("de");
    if ((await this.staff.list()).some((agent) => same(agent.name))) throw new Error(`Es heißt schon jemand ${name}. Wähle einen anderen Namen.`);
    await this.staff.hire({ name, rolle: person.rolle.trim().toLowerCase(), raum: person.raum, beschreibung: person.beschreibung.trim() || roleDescription(person.rolle) });
    this.candidate = null;
  }

  /** nach: wer die offene Arbeit übernimmt; ohne Angabe wird sie verworfen */
  fire(id: string, nach?: string): Promise<void> { return this.changeStaff(() => this.dismiss(id, nach)); }

  private async dismiss(id: string, nach?: string): Promise<void> {
    const staff = await this.staff.list();
    const agent = staff.find((a) => a.id === id);
    if (!agent) throw new Error("Diese Person arbeitet hier nicht mehr.");
    const jobs = this.open().filter((job) => job.agent === id);
    if (jobs.some((job) => ACTIVE.has(job.status) && !job.geteilt)) throw new Error(`${agent.name} arbeitet gerade. Halte den Auftrag zuerst an.`);
    if (nach !== undefined && !staff.some((a) => a.id === nach && a.id !== id && a.raum === agent.raum)) throw new Error("Übernehmen kann nur jemand aus demselben Raum.");
    for (const job of jobs.filter((j) => !j.teil)) await (nach ? this.queue.reassign(job.id, nach) : this.discard(job.id));
    // Teile eines gemeinsamen Plans werden nie verworfen, sie warten auf jemand anderen
    await this.shared.release(id, nach);
    await this.staff.fire(id);
  }

  // --- Aufträge

  /** an: Kennung einer Person oder eines Raums. Beim Raum bekommt ihn, wer am wenigsten zu tun hat. */
  async assign(an: string, auftrag: string): Promise<Job> {
    const agent = await this.pick(an);
    const job = await this.queue.add({ raum: agent.raum, agent: agent.id, auftrag });
    this.deps.changed();
    this.kick();
    return job;
  }

  /** Wählt die Person und fragt nach Vertrauen; der gemeinsame Teil von assign und assignPlan. */
  private async pick(an: string): Promise<Agent> {
    const staff = await this.staff.list();
    const load = (agent: Agent) => this.open().filter((job) => job.agent === agent.id).length;
    // Tester prüfen, sie bekommen Aufträge nur persönlich
    const agent = staff.find((a) => a.id === an) ?? staff.filter((a) => a.raum === an && a.rolle !== "tester").sort((a, b) => load(a) - load(b))[0];
    if (!agent) throw new Error("In diesem Raum ist niemand, der den Auftrag übernehmen kann.");
    const projekt = this.room(agent.raum)?.projekt;
    if (!projekt) throw new Error("Dieser Raum hat kein Projekt.");
    // Jetzt fragen, solange der Nutzer davorsitzt, nicht erst mitten in der Warteschlange
    if (!(await this.deps.trusted(projekt))) throw new Error(UNTRUSTED);
    // Während der Frage kann sich das Team geändert haben
    const still = (await this.staff.list()).some((a) => a.id === agent.id && a.raum === agent.raum);
    if (this.staffing) throw new Error("Am Team wird gerade etwas geändert. Warte, bis das fertig ist.");
    if (!still || this.room(agent.raum)?.projekt !== projekt) throw new Error(`${agent.name} ist nicht mehr in diesem Raum. Gib den Auftrag noch einmal.`);
    return agent;
  }

  /** Ein fertiger Plan wird zu einem Auftrag, der dort Aufgabe für Aufgabe durchläuft. */
  async assignPlan(an: string, datei: string, digest: string): Promise<Job> {
    const agent = await this.pick(an);
    const projekt = this.room(agent.raum)?.projekt!;
    const { markdown, plan, stand, overview } = await this.readPlan(projekt, datei, digest);
    if (overview.needsError) throw new Error(overview.needsError);
    const staff = await this.staff.list();
    if (this.staffing || !staff.some((a) => a.id === agent.id && a.raum === agent.raum)) throw new Error("Am Team hat sich gerade etwas geändert. Gib den Plan noch einmal.");
    const key = `${folderKey(projekt)}|${plan.datei}`;
    if (this.assigning.has(key)) throw new Error("Dieser Plan wird gerade übergeben.");
    const same = this.open().find((job) => !job.teil && job.plan?.datei === plan.datei && folderKey(this.room(job.raum)?.projekt ?? "") === folderKey(projekt));
    if (same) throw new Error(`Dieser Plan liegt schon bei ${(same.geteilt ? this.room(same.raum)?.name : staff.find((a) => a.id === same.agent)?.name) ?? "jemandem"}.`);
    this.assigning.add(key);
    const id = crypto.randomUUID().slice(0, 8);
    // Erst die Kopie, dann der Auftrag: Sonst könnte ein kick() dazwischen einen Auftrag ohne Datei starten
    try {
      await mkdir(this.folder(id), { recursive: true });
      await writeFile(join(this.folder(id), "plan.md"), markdown);
      const base = { raum: agent.raum, auftrag: `Plan: ${plan.titel}`, id, plan, stand };
      // Nur ein Raum teilt sich einen Plan, eine Person baut ihn allein
      const job = an !== agent.id && overview.teilbar
        ? await this.shared.create(projekt, base, overview.tasks)
        : await this.queue.add({ ...base, agent: agent.id });
      this.deps.changed();
      this.kick();
      return job;
    } finally { this.assigning.delete(key); }
  }

  /** Liest einen Plan genau in der Fassung, die der Nutzer gesehen hat. */
  private async readPlan(projekt: string, datei: string, digest: string): Promise<{ markdown: string; plan: PlanRef; stand: PlanStand; overview: PlanOverview }> {
    const overview = await inspectPlan(projekt, datei);
    const { file, title, tasks } = overview;
    const markdown = await readFile(join(projekt, file), "utf8");
    if (planDigest(markdown) !== digest) throw new Error("Der Plan hat sich geändert, seit du ihn angesehen hast. Sieh ihn dir noch einmal an.");
    const stand: PlanStand = { erledigt: tasks.filter((t) => t.committed).length, gesamt: tasks.length };
    if (stand.erledigt === stand.gesamt) throw new Error("In diesem Plan ist nichts mehr offen.");
    return { markdown, plan: { datei: file, titel: title, digest }, stand, overview };
  }

  stop(id: string): void {
    const job = this.queue.list().find((j) => j.id === id);
    if (job?.teil) throw new Error(SHARED);
    const halt = (running: string) => {
      const worker = this.workers.get(running);
      this.halted.add(running);
      worker?.stop();
    };
    if (job?.geteilt) {
      this.track(this.shared.stop(id, halt).then(() => this.deps.changed()));
      return;
    }
    const worker = this.workers.get(id);
    if (worker) worker.stop();
    else if (ACTIVE.has(this.job(id).status)) this.halted.add(id);
  }

  async resume(id: string): Promise<void> {
    await this.exclusive(id, async (job) => {
      if (job.status !== "angehalten") throw new Error("Nur Angehaltenes lässt sich fortsetzen.");
      if (job.geteilt) await this.shared.resume(id);
      else await this.queue.setStatus(id, "wartet");
    });
    this.kick();
  }

  async moveToFront(id: string): Promise<void> {
    const job = this.job(id);
    if (job.teil) throw new Error(SHARED);
    if (job.geteilt) await this.shared.moveToFront(id);
    else await this.queue.moveToFront(id);
    this.deps.changed();
  }

  /** Zurück an den Agenten, mit einem Hinweis, was fehlt. digest: korrigierte Fassung des Plans übernehmen */
  async sendBack(id: string, text: string, digest?: string): Promise<void> {
    await this.exclusive(id, async (job) => {
      if (!["zur_abnahme", "gescheitert", "angehalten"].includes(job.status)) throw new Error("Dieser Auftrag lässt sich gerade nicht zurückgeben.");
      if (job.status === "zur_abnahme" && !text.trim()) throw new Error("Schreib dazu, was anders werden soll.");
      const projekt = this.room(job.raum)?.projekt;
      // Zuerst lesen: Passt die Fassung nicht, bleibt alles beim Alten
      const fresh = digest && projekt && job.plan && inPlan(job) ? await this.readPlan(projekt, job.plan.datei, digest) : undefined;
      if (job.geteilt) {
        if (fresh?.overview.needsError) throw new Error(fresh.overview.needsError);
        await this.shared.sendBack(job, text.trim(), fresh && { markdown: fresh.markdown, plan: fresh.plan, gesamt: fresh.stand.gesamt, tasks: fresh.overview.tasks });
        return;
      }
      if (job.workspace && inPlan(job)) await setAside(job.workspace, join(this.folder(id), `runde-${job.runde}.diff`));
      else if (job.workspace) await saveWorkspace(job.workspace, `Zwischenstand ${id}.${job.runde}`);
      const why = job.status === "gescheitert" ? `${FAILURE}${job.bericht ?? ""}`.slice(0, MAX_HINT / 2) : "";
      // Ohne neuen Text bleibt der bisherige Hinweis, nur ein alter Fehlergrund weicht dem neuen
      const previous = job.hinweis ?? "";
      const before = text.trim() || (why ? previous.split(FAILURE)[0].trim() : previous);
      const hinweis = [before.slice(0, MAX_HINT - why.length - 2), why].filter(Boolean).join("\n\n");
      const plan = job.plan && { ...job.plan, ...fresh?.plan, zurueck: job.stand?.aufgabe };
      const stand = fresh && job.stand ? { ...job.stand, gesamt: fresh.stand.gesamt } : job.stand;
      if (fresh) await writeFile(join(this.folder(id), "plan.md"), fresh.markdown);
      await this.queue.update(id, { status: "wartet", runde: job.runde + 1, hinweis, ...(plan ? { plan, stand } : {}) });
    });
    this.kick();
  }

  async accept(id: string): Promise<void> {
    await this.exclusive(id, async (job) => {
      if (job.status !== "zur_abnahme" || !job.workspace) throw new Error("Hier gibt es nichts abzunehmen.");
      if (!this.deps.free()) throw new Error("Der Agent im Chat arbeitet gerade. Warte, bis er fertig ist.");
      const result = await acceptWorkspace(job.workspace);
      if (result.ok) {
        const uebrig = [result.uebrig, job.geteilt ? await this.shared.cleanUp(id) : undefined].filter(Boolean).join(", ");
        await this.queue.update(id, { status: "fertig", workspace: undefined, bericht: uebrig ? `Übernommen. Der Ordner ließ sich nicht löschen: ${uebrig}` : "Übernommen." });
        return;
      }
      if (result.reason !== "konflikt") throw new Error(REASONS[result.reason]);
      // In einem Plan stecken Stunden, den fängt niemand wegen eines Konflikts von vorn an
      if (job.plan) throw new Error(`Das Projekt hat sich inzwischen geändert, und die Arbeit passt nicht mehr dazu. Sie bleibt im Branch ${job.workspace.branch}. Führe ihn selbst zusammen und nimm danach ab, oder verwirf den Auftrag.`);
      // Neu ansetzen auf dem heutigen Stand; die alte Arbeit bleibt als Datei und als Vorlage
      const diff = await workspaceDiff(job.workspace);
      await saveDiff(job.workspace, join(this.folder(id), `runde-${job.runde}.diff`));
      await discardWorkspace(job.workspace);
      await this.queue.update(id, { status: "wartet", workspace: undefined, eingerichtet: false, runde: job.runde + 1, hinweis: `Das Projekt hat sich inzwischen geändert, und deine Arbeit passte nicht mehr dazu. Setze den Auftrag auf dem neuen Stand noch einmal um. So sah deine Lösung aus:\n${diff}`.slice(0, MAX_HINT) });
    });
    this.kick();
  }

  async discard(id: string): Promise<void> {
    await this.exclusive(id, async (job) => {
      if (job.geteilt) return this.shared.discard(job);
      // Zuerst aus der Warteschlange nehmen, sonst startet der Auftrag während des Aufräumens
      await this.queue.hold(id);
      if (job.workspace) await discardWorkspace(job.workspace);
      await this.queue.remove(id);
    });
  }

  async diff(id: string): Promise<string> {
    const job = this.job(id);
    return job.workspace ? workspaceDiff(job.workspace) : "";
  }

  pause(on: boolean): void { this.paused = on; this.deps.changed(); if (!on) this.kick(); }

  /** Füllt alle freien Plätze. Aufrufen, sobald etwas frei geworden sein könnte. */
  kick(): void {
    // Während sich das Team ändert, bekommt niemand etwas: Die gehende Person hinge sonst daran
    if (this.closing || this.paused || this.thinking || this.staffing || !this.deps.free()) return;
    if (!this.queue.list().some((job) => job.status === "wartet")) return;
    this.picking += 1;
    const pick = this.staff.list().then((staff) => this.queue.next(pickFor(staff))).finally(() => { this.picking -= 1; });
    const settled: Promise<unknown> = pick.catch(() => undefined).finally(() => { this.picks.delete(settled); });
    this.picks.add(settled);
    const work = pick.then(async (job) => {
      if (!job) return;
      // Ist noch ein Platz frei, holt der nächste Aufruf den nächsten Auftrag
      this.kick();
      await this.work(job);
    });
    this.track(work);
  }

  /** close() wartet auf alles, was hier läuft. */
  private track(work: Promise<unknown>): void {
    const tracked: Promise<void> = work.then(() => undefined, () => undefined).finally(() => { this.running.delete(tracked); });
    this.running.add(tracked);
  }

  /** Hält an und wartet, bis kein Prozess mehr läuft. */
  async close(): Promise<void> {
    this.closing = true;
    // Ein Auftrag, der gerade erst startet, hat noch keinen Prozess
    while (this.running.size) {
      for (const worker of this.workers.values()) worker.stop();
      await Promise.race([Promise.all(this.running), Bun.sleep(200)]);
    }
  }

  private async work(job: Job): Promise<void> {
    const started = Date.now();
    const problems: string[] = [];
    /** Höchster Versuch je Aufgabe */
    const attempts = new Map<string, number>();
    const planned = inPlan(job);
    let stand = job.stand;
    /** Hat der Ablauf überhaupt begonnen? Sonst gehört der Lauf nicht in die Akte */
    let begun = false;
    let end: Extract<WorkerEvent, { type: "ende" }> | undefined;
    let agent: Agent | undefined;
    // Nur für Teile eines gemeinsamen Plans
    const { teil } = job;
    let release: () => void = () => undefined;
    const joined: Joined = {};
    /** Gilt, sobald der Ablauf beginnt: dann hat das Einrichten geklappt */
    let lock: string | undefined;
    this.deps.changed();
    try {
      // Der Sammelauftrag erfährt sofort, dass jemand an einer Aufgabe sitzt
      const staff = await this.staff.list();
      if (teil) await this.queue.edit((jobs) => this.shared.settle(jobs, teil.von, staff));
      agent = staff.find((a) => a.id === job.agent);
      const projekt = this.room(job.raum)?.projekt;
      if (!agent || !projekt) throw new Error("Zu diesem Auftrag fehlt die Person oder das Projekt.");
      const person = agent;
      if (!(await this.deps.trusted(projekt))) throw new Error(UNTRUSTED);
      const { file, setUp } = await this.prepare(job, person, projekt, staff.find((a) => a.raum === job.raum && a.rolle === "tester" && a.id !== person.id));
      lock = setUp;
      // Während der Vorbereitung kann schon jemand anhalten oder das Programm beenden
      if (this.closing || this.halted.has(job.id)) end = { type: "ende", outcome: "stopped", report: "Vor dem Start angehalten." };
      else {
        let updates: Promise<unknown> = Promise.resolve();
        const worker = this.deps.start(file, (event) => {
          this.deps.live(job, person, event);
          if (event.type === "ende") end = event;
          if (event.type === "notizen") updates = updates.then(() => this.staff.setNotes(person.id, event.text)).catch(() => undefined);
          if (teil && event.type === "bereit") {
            updates = updates.then(() => this.shared.begun(job)).catch(() => undefined);
            release = this.shared.gate(teil.von, () => worker.go());
          }
          if (teil && event.type === "eingeholt") {
            // Erst vorrücken, dann die Sperre freigeben
            updates = updates.then(() => this.shared.joined(job, event, joined)).catch(() => undefined).then(release);
          }
          if (event.type !== "plan") return;
          const next = planned && stand ? nextStand(stand, event.event) : stand;
          if (next !== stand) {
            stand = next;
            updates = updates.then(() => this.queue.update(job.id, { stand: next })).then(() => this.deps.changed()).catch(() => undefined);
          }
          // Der Ablauf beginnt erst, wenn das Einrichten geklappt hat
          if (event.event.type === "start") updates = updates.then((): Promise<unknown> => (teil ? this.shared.begun(job, lock) : this.queue.update(job.id, { eingerichtet: true }))).catch(() => undefined);
          if (event.event.type === "problem") problems.push(event.event.text.slice(0, 1000));
          if (event.event.type !== "phase") return;
          begun = true;
          attempts.set(event.event.task, Math.max(attempts.get(event.event.task) ?? 0, event.event.attempt));
          const status = event.event.phase === "umsetzen" ? "arbeitet" as const : "prueft" as const;
          updates = updates.then(() => this.queue.setStatus(job.id, status)).then(() => this.deps.changed()).catch(() => undefined);
        });
        this.workers.set(job.id, worker);
        this.deps.changed();
        const errors = await worker.done;
        await updates;
        if (!end) {
          end = { type: "ende", outcome: this.closing ? "stopped" : "failed", report: `Der Prozess endete unerwartet.\n${errors.slice(-1500)}`.trim() };
          this.deps.live(job, person, end);
        }
      }
    } catch (error) { end = { type: "ende", outcome: "failed", report: error instanceof Error ? error.message : String(error) }; }
    this.workers.delete(job.id);
    // Auch wer ohne „eingeholt“ endet, gibt die Sperre frei
    release();
    let { outcome, report } = end;
    if (teil) {
      // Maßgeblich ist, ob der Sammelzweig vorgerückt ist, nicht wie der Prozess endete
      if (joined.ok) outcome = "done";
      else if (joined.text && outcome !== "stopped") { outcome = "failed"; report = joined.text; }
      else if (outcome === "done") { outcome = "failed"; report = "Die Aufgabe wurde nicht in den Sammelzweig übernommen."; }
    }
    if (agent && (begun || joined.ok)) {
      const ergebnis = outcome === "done" ? "bestanden" as const : outcome === "failed" ? "gescheitert" as const : "angehalten" as const;
      await this.staff.record(agent.id, { auftrag: job.id, ergebnis, nachbesserungen: [...attempts.values()].reduce((sum, n) => sum + n, 0), dauerMs: Date.now() - started, einwaende: problems, at: Date.now() }).catch(() => undefined);
    }
    const finished = planned && outcome === "done" && job.plan && stand ? { plan: { ...job.plan, fertig: true }, stand: { erledigt: stand.gesamt, gesamt: stand.gesamt } } : {};
    if (teil) await this.shared.finish(job.id, { outcome, report, conflict: joined.conflict, halted: () => this.halted.has(job.id) });
    else await this.queue.update(job.id, { status: outcome === "done" ? "zur_abnahme" : outcome === "failed" ? "gescheitert" : "angehalten", bericht: report, ...finished });
    // Erst jetzt ist der Lauf nicht mehr aktiv: Ein Klick bis hierher darf die nächste Runde nicht treffen
    this.halted.delete(job.id);
    this.deps.changed();
    this.kick();
  }

  /** Rückmeldung mitten im Plan. Der Plan bleibt unverändert, deshalb steht sie vor der Aufgabe. */
  private async feedback(job: Job): Promise<{ umsetzer: string; pruefer: string }> {
    // Ist die Aufgabe inzwischen bestanden, hat sich der Hinweis erledigt
    // Ein Teil hat nur seine eigene Aufgabe, sein Hinweis gilt immer ihr
    const aufgabe = job.teil?.aufgabe ?? job.plan?.zurueck;
    if (!inPlan(job) || !job.hinweis || (!job.teil && job.plan?.zurueck !== job.stand?.aufgabe)) return { umsetzer: "", pruefer: "" };
    const head = `Rückmeldung zu ${aufgabe ?? "der nächsten Aufgabe"}, gilt nur für sie:\n`;
    const own = job.hinweis.split(FAILURE)[0].trim();
    const diff = await readFile(join(this.folder(job.id), `runde-${job.runde - 1}.diff`), "utf8").catch(() => "");
    const umsetzer = [head + job.hinweis, diff && `So sah der letzte Versuch aus. Er wurde zurückgenommen:\n${diff}`].filter(Boolean).join("\n\n").slice(0, MAX_HINT);
    return { umsetzer, pruefer: own && head + own };
  }

  /** Legt Workspace, Plan und Auftragsdatei an. */
  private async prepare(job: Job, agent: Agent, projekt: string, tester?: Agent): Promise<{ file: string; setUp?: string }> {
    const setup = await this.setups.get(projekt);
    const part = job.teil && await this.shared.prepare(job, agent.id);
    let workspace = part ? part.workspace : job.workspace;
    const einrichten = (part ? part.eingerichtet : job.eingerichtet) ? "" : setup.einrichten;
    if (!workspace) {
      const top = await runProcess("git", ["-C", projekt, "rev-parse", "--show-toplevel"]);
      if (top.code !== 0) throw new Error("Dieser Projektordner ist kein Git-Repository.");
      workspace = await createWorkspace({ repo: top.stdout.trim(), root: this.deps.root, agent: agent.id, job: job.id });
      await this.queue.update(job.id, { workspace });
    }
    const folder = this.folder(job.id);
    await mkdir(folder, { recursive: true });
    const plan = join(folder, `runde-${job.runde}.md`);
    const auftrag = job.plan ? `Nachbessern am fertigen Plan „${job.plan.titel}“.\nAlle Aufgaben sind umgesetzt, ändere nur, was die Rückmeldung verlangt.` : job.auftrag;
    // Alle Teile arbeiten mit der Fassung, die beim Sammelauftrag liegt
    await writeFile(plan, inPlan(job) ? roomPlan(await readFile(join(this.folder(job.teil?.von ?? job.id), "plan.md"), "utf8"), setup.pruefen) : orderPlan({ id: job.id, runde: job.runde, auftrag, hinweis: job.hinweis, pruefen: setup.pruefen }));
    const notizen = await this.staff.notes(agent.id);
    const introduce = ({ name, beschreibung }: Agent) => `Du heißt ${name}. ${beschreibung}`;
    const back = await this.feedback(job);
    const order: WorkOrder = {
      projekt, workspace: workspace.path, plan, einrichten, notizen, home: this.deps.home, ...part?.order,
      einrichtenNachMerge: part ? setup.einrichten || undefined : undefined,
      sperre: setup.einzeln ? lockFile(this.deps.root, projekt) : undefined,
      umsetzer: [introduce(agent), notizen && `Deine Notizen aus früheren Aufträgen:\n${notizen}`, back.umsetzer].filter(Boolean).join("\n\n"),
      pruefer: [tester ? introduce(tester) : "", back.pruefer].filter(Boolean).join("\n\n")
    };
    const file = join(folder, "auftrag.json");
    await writeFile(file, JSON.stringify(order, null, 2));
    return { file, setUp: einrichten ? part?.lock : undefined };
  }

  private async compare(plan: FirmPlan): Promise<Proposal> {
    const diff = diffFirmPlan(this.plan ?? { ...plan, raeume: [] }, plan);
    const staff = await this.staff.list();
    // Auch wer in einem Raum ohne Projekt säße, hätte nichts mehr zu tun
    const gone = (this.plan?.raeume ?? []).filter((old) => plan.raeume.find((room) => room.id === old.id)?.art !== "workspace");
    return { plan, diff, besetzt: gone.filter((room) => staff.some((agent) => agent.raum === room.id)).map((room) => room.id) };
  }

  private async think(job: () => Promise<void>): Promise<void> {
    if (this.busy) throw new Error("Die Firma arbeitet gerade. Halte den Auftrag an oder warte, bis er fertig ist.");
    if (!this.deps.free()) throw new Error("Der Agent im Chat arbeitet gerade. Warte, bis er fertig ist.");
    this.thinking = true;
    this.deps.changed();
    try { await job(); }
    finally { this.thinking = false; this.deps.changed(); this.kick(); }
  }

  /** Ein Doppelklick darf niemanden doppelt einstellen. */
  private async changeStaff(action: () => Promise<void>): Promise<void> {
    if (this.staffing) throw new Error("Am Team wird gerade etwas geändert. Warte, bis das fertig ist.");
    this.staffing = true;
    try {
      await Promise.all(this.picks);
      await action();
    }
    finally {
      await this.recompare().catch(() => undefined);
      await this.shared.settleAll().catch(() => undefined);
      this.staffing = false;
      this.deps.changed();
      this.kick();
    }
  }

  /** Nach einer Änderung am Team sitzt vielleicht woanders jemand. */
  private async recompare(): Promise<void> {
    const old = this.proposal;
    if (!old) return;
    const next = await this.compare(old.plan);
    // Inzwischen verworfen oder ersetzt: dann bleibt es dabei
    if (this.proposal === old) this.proposal = next;
  }

  /** Ein Doppelklick darf nicht zweimal mergen. */
  private async exclusive(id: string, action: (job: Job) => Promise<void>): Promise<void> {
    if (this.locked.has(id)) throw new Error("An diesem Auftrag wird gerade etwas geändert.");
    this.locked.add(id);
    try {
      const job = this.job(id);
      if (job.teil) throw new Error(SHARED);
      await action(job);
    }
    finally { this.locked.delete(id); this.deps.changed(); }
  }

  private async save(plan: FirmPlan): Promise<void> {
    await mkdir(this.deps.root, { recursive: true });
    await writeFile(`${this.file}.tmp`, JSON.stringify(plan, null, 2));
    await rename(`${this.file}.tmp`, this.file);
    this.plan = plan;
  }

  private get file(): string { return join(this.deps.root, "firma.json"); }
  private folder(id: string): string { return join(this.deps.root, "auftraege", id); }
  private room(id: string): Room | undefined { return this.plan?.raeume.find((room) => room.id === id); }
  private workrooms(): Room[] { return (this.plan?.raeume ?? []).filter((room) => room.art === "workspace"); }
  private open(): Job[] { return this.queue.list().filter((job) => job.status !== "fertig"); }
  private job(id: string): Job {
    const job = this.queue.list().find((j) => j.id === id);
    if (!job) throw new Error("Diesen Auftrag gibt es nicht mehr.");
    return job;
  }
}
