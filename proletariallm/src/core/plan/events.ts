export type PlanPhase = "umsetzen" | "pruefen" | "begutachten";
export type PlanOutcome = "done" | "failed" | "stopped";

/** Fortschritt eines Plans. `at` ist die Uhrzeit in Millisekunden, damit Server und Browser dieselbe Dauer errechnen. */
export type PlanEvent =
  | { type: "start"; file: string; tasks: Array<{ id: string; title: string }>; at: number }
  | { type: "phase"; task: string; phase: PlanPhase; attempt: number; at: number }
  | { type: "problem"; task: string; text: string; at: number }
  | { type: "done"; task: string; commit: string; at: number }
  | { type: "end"; file: string; outcome: PlanOutcome; report: string; at: number };
