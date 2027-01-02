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
  /** Teil eines geteilten Plans: Nur diese Aufgabe wird gebaut */
  aufgabe?: string;
  /** Kennungen aller Aufgaben dieses geteilten Laufs: Nur ihre Prüfbefehle zählen nach dem Zusammenführen */
  teile?: string[];
  /** Dahin wird danach zusammengeführt; erst nach „weiter“ vom Hauptprozess */
  sammelzweig?: string;
  /** Befehl, falls das Einholen eine Lockdatei ändert; gilt auch, wenn einrichten leer ist */
  einrichtenNachMerge?: string;
  /** Sperrdatei: Jeder Prüfbefehl läuft darunter, damit nie zwei zugleich prüfen */
  sperre?: string;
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

/** Eine Zeile JSON je Ereignis auf der Standardausgabe. Zurück kommen „stop“ und „weiter“. */
export type WorkerEvent =
  | { type: "model"; model: string }
  | { type: "step"; step: WorkStep }
  | { type: "plan"; event: PlanEvent }
  | { type: "notizen"; text: string }
  /** Die Aufgabe ist committet; jetzt wartet der Prozess auf „weiter“ */
  | { type: "bereit" }
  | { type: "eingeholt"; ok: boolean; grund?: "konflikt" | "rot"; text?: string }
  | { type: "ende"; outcome: PlanOutcome; report: string };
