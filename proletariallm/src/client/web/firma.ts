import type { Firma, FirmaDeps } from "@/core/firma/firma";
import type { PlanOverview, PlanSummary } from "@/core/plan/overview";
import { applyFirma, type FirmaEvent, type FirmaMessage, type FirmaState } from "./firma-state";

/** Verbindet die Firma mit den Fenstern: ein Stand, daraus Ereignisse. */
export class FirmaDesk {
  private state!: FirmaState;
  private readonly firma: Firma;
  private readonly listeners = new Set<(event: FirmaEvent) => void>();
  private refreshing?: Promise<void>;
  private stale = false;

  /** create bekommt die Rückmeldungen, die der Schreibtisch braucht */
  constructor(create: (hooks: Pick<FirmaDeps, "changed" | "live">) => Firma) {
    this.firma = create({
      changed: () => { void this.refresh().catch(() => undefined); },
      live: (job, agent, event) => {
        const emit = (run: Extract<FirmaEvent, { type: "firma_run" }>["event"]) => this.emit({ type: "firma_run", event: run });
        if (event.type === "model") emit({ type: "job", job: {
          id: job.id, kind: "agent", title: job.auftrag.trim().split("\n")[0], agent: agent.name, model: event.model, prompt: job.hinweis ? `${job.auftrag}\n\nRückmeldung:\n${job.hinweis}` : job.auftrag,
          status: "running", startedAt: Date.now(), endedAt: null, items: [], output: "", planned: false, stoppable: true
        } });
        if (event.type === "step") emit({ type: "job_step", id: job.id, step: event.step });
        if (event.type === "ende") emit({ type: "job_end", id: job.id, status: event.outcome, at: Date.now() });
      }
    });
  }

  async load(): Promise<void> {
    await this.firma.load();
    this.state = { view: await this.firma.view(), jobs: [] };
  }

  snapshot(): FirmaState { return this.state; }
  subscribe(listener: (event: FirmaEvent) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }
  diff(id: string): Promise<string> { return this.firma.diff(id); }
  plans(projekt: string): Promise<PlanSummary[]> { return this.firma.plans(projekt); }
  planOverview(projekt: string, datei: string): Promise<PlanOverview> { return this.firma.planOverview(projekt, datei); }
  kick(): void { this.firma.kick(); }
  close(): Promise<void> { return this.firma.close(); }

  async handle(message: FirmaMessage): Promise<void> {
    const { firma } = this;
    switch (message.type) {
      case "firma_propose": return firma.propose(message.wunsch);
      case "firma_adopt": return firma.adopt(message.projekte, message.umzug);
      case "firma_drop": return firma.dropProposal();
      case "firma_setup": return firma.setUpProject(message.projekt, message.setup);
      case "firma_search": return firma.search(message.satz);
      case "firma_hire": return firma.hire(message.person);
      case "firma_fire": return firma.fire(message.id, message.nach);
      case "firma_assign": await firma.assign(message.an, message.auftrag); return;
      case "firma_stop": return firma.stop(message.id);
      case "firma_resume": return firma.resume(message.id);
      case "firma_front": return firma.moveToFront(message.id);
      case "firma_accept": return firma.accept(message.id);
      case "firma_discard": return firma.discard(message.id);
      case "firma_plan": await firma.assignPlan(message.an, message.datei, message.digest); return;
      case "firma_back": return firma.sendBack(message.id, message.text, message.digest);
      case "firma_pause": return firma.pause(message.on);
    }
  }

  private emit(event: FirmaEvent): void {
    this.state = applyFirma(this.state, event)!;
    for (const listener of this.listeners) listener(event);
  }

  /** Mehrere Änderungen kurz nacheinander ergeben einen Stand, und nie überholt ein alter den neuen. */
  private refresh(): Promise<void> {
    this.stale = true;
    return this.refreshing ??= (async () => {
      try {
        while (this.stale) {
          this.stale = false;
          this.emit({ type: "firma_view", view: await this.firma.view() });
        }
      } finally { this.refreshing = undefined; }
    })();
  }
}
