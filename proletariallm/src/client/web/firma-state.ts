import type { FirmaView, Moves } from "@/core/firma/firma";
import type { ProjectSetup } from "@/core/firma/projects";
import type { Job } from "@/core/firma/queue";
import type { NewAgent } from "@/core/firma/staff";
import { applyEvent, emptyState, type UiEvent, type UiJob } from "./state";

/** jobs: Verläufe der Aufträge seit dem Programmstart, Kennung wie der Auftrag */
export interface FirmaState { view: FirmaView; jobs: UiJob[] }

export type RunEvent = Extract<UiEvent, { type: "job" | "job_step" | "job_end" }>;
export type FirmaEvent =
  | { type: "firma"; state: FirmaState }
  | { type: "firma_view"; view: FirmaView }
  | { type: "firma_run"; event: RunEvent }
  | { type: "firma_refused"; message: string; request: FirmaMessage };

export type FirmaMessage =
  | { type: "firma_propose"; wunsch: string }
  | { type: "firma_adopt"; projekte: Record<string, string>; umzug: Moves }
  | { type: "firma_drop" }
  | { type: "firma_setup"; projekt: string; setup: ProjectSetup }
  | { type: "firma_search"; satz: string }
  | { type: "firma_hire"; person: NewAgent }
  /** nach: wer die offene Arbeit übernimmt, sonst wird sie verworfen */
  | { type: "firma_fire"; id: string; nach?: string }
  /** an: Raum oder Person */
  | { type: "firma_assign"; an: string; auftrag: string }
  | { type: "firma_stop" | "firma_resume" | "firma_front" | "firma_accept" | "firma_discard"; id: string }
  /** digest: die angesehene Fassung des Plans */
  | { type: "firma_plan"; an: string; datei: string; digest: string }
  /** digest: korrigierte Fassung des Plans übernehmen */
  | { type: "firma_back"; id: string; text: string; digest?: string }
  | { type: "firma_pause"; on: boolean };

export const isFirmaEvent = (event: UiEvent | FirmaEvent): event is FirmaEvent => event.type.startsWith("firma");

/** Server und Browser rechnen gleich, wie bei applyEvent. */
export function applyFirma(state: FirmaState | null, event: FirmaEvent): FirmaState | null {
  if (event.type === "firma") return event.state;
  if (!state) return state;
  if (event.type === "firma_view") return { ...state, view: event.view };
  if (event.type === "firma_run") return { ...state, jobs: applyEvent({ ...emptyState(), jobs: state.jobs }, event.event).jobs };
  return state;
}

const NEEDS_USER: ReadonlySet<Job["status"]> = new Set(["zur_abnahme", "gescheitert", "angehalten", "braucht_dich"]);
export const waitingForUser = (state: FirmaState | null): number => state?.view.auftraege.filter((job) => !job.teil && NEEDS_USER.has(job.status)).length ?? 0;
