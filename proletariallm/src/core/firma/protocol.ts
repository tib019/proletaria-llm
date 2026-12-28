import type { PlanEvent, PlanOutcome } from "@/core/plan/events";

/** Was der eigene Prozess für einen Auftrag wissen muss; steht als Datei neben dem Plan. */
export interface WorkOrder {
  /** Von hier kommen Einstellungen und Vertrauen, nie aus dem Workspace: Den ändert der Agent selbst */
  projekt: string;
  workspace: string;
  plan: string;
  /** Befehl für einen neuen Workspace, sonst leer */
  einrichten: string;
  umsetzer: string;
  pruefer: string;
  notizen: string;
  /** nur für Tests: statt ~/.proletaria */
  home?: string;
}

/** Ein Schritt im Verlauf, wie ihn die Oberfläche versteht */
export type WorkStep =
  | { type: "text"; text: string }
  | { type: "reasoning"; text: string }
  | { type: "tool_progress"; name: string; path?: string; chars: number }
  | { type: "notice"; text: string; level: "info" | "error" }
  | { type: "tool_start"; name: string; input: Record<string, unknown> }
  | { type: "tool_end"; status: "completed" | "failed" | "blocked"; output: string };

/** Eine Zeile JSON je Ereignis auf der Standardausgabe. Zurück kommt nur „stop“. */
export type WorkerEvent =
  | { type: "model"; model: string }
  | { type: "step"; step: WorkStep }
  | { type: "plan"; event: PlanEvent }
  | { type: "notizen"; text: string }
  | { type: "ende"; outcome: PlanOutcome; report: string };
