import type { ImageStore } from "@/core/images";
import type { PlanEvent } from "@/core/plan/events";
import type { ProviderAdapter } from "@/provider/core/contracts";
import type { RuntimeContext } from "@/core/context";
import type { ToolRegistry, ToolExecutionResult, ToolServices } from "@/runtime/tools";
import type { HookEngine } from "@/runtime/hooks";
import type { Store } from "@/state/store";
import type { AppState } from "@/state/app/types";
import type { ImageRef } from "@/shared/types";
import type { SessionState } from "@/state/session/types";

export interface AgentTurnInput {
  prompt: string;
  /** schon abgelegte Bilder zu dieser Nachricht */
  images?: ImageRef[];
  systemPrompt?: string;
}

export interface AgentTurnResult {
  assistantText: string;
  /** Anzahl Modell-Durchläufe in diesem Turn */
  passes: number;
  stoppedBy?: "end" | "max_turns" | "hook" | "error" | "length" | "aborted";
}

/** Ein Subagent oder Plan-Agent, der gerade startet */
export interface AgentRunInfo {
  title: string;
  /** Art des Agenten, z. B. general-purpose, Umsetzer, Prüfer */
  agent: string;
  prompt: string;
  model: string;
  /** Seine Schritte stehen zusätzlich im Hauptverlauf (Plan-Modus) */
  planned?: boolean;
  /** hält nur diesen Agenten an; fehlt, wenn das nicht einzeln geht */
  stop?: () => void;
}
export interface AgentRunSink extends AgentEventSink {
  onEnd(status: "done" | "failed" | "stopped", error?: string): void;
}

/** Rückmeldungen während eines Turns – fürs Terminal und für die Sprachausgabe (ADR-008). */
export interface AgentEventSink {
  onText?(text: string): void;
  onReasoning?(text: string): void;
  /** Das Modell schreibt gerade an einem Aufruf, er startet erst danach */
  onToolProgress?(progress: { toolName: string; path?: string; chars: number }): void;
  /** Hinweis der Runtime an den Nutzer, nicht vom Modell */
  onNotice?(text: string): void;
  /** Fortschritt des Plan-Modus */
  onPlan?(event: PlanEvent): void;
  onToolStart?(toolName: string, input: Record<string, unknown>): void;
  onToolEnd?(toolName: string, result: ToolExecutionResult): void;
  /** Wer einen eigenen Empfänger liefert, bekommt die Schritte des Agenten getrennt; sonst kommen sie mit Vorsatz über onToolStart */
  onAgentStart?(run: AgentRunInfo): AgentRunSink;
}

export interface AgentExecutionContext {
  provider: ProviderAdapter;
  toolRegistry: ToolRegistry;
  appStore: Store<AppState>;
  sessionStore: Store<SessionState>;
  runtimeContext: RuntimeContext;
  services?: ToolServices;
  hooks?: HookEngine;
  /** Ablage für Bilder, sonst .proletaria/images im Arbeitsordner */
  images?: ImageStore;
  systemPrompt?: string;
  /** Standard 100; Claude Code hat kein festes Limit, eine Obergrenze schützt vor Endlosschleifen */
  maxTurns?: number;
  events?: AgentEventSink;
  /** Modell für diesen Agenten (Subagent oder Router), sonst config.model */
  model?: string;
  /** Modell für Anfragen, in denen Bilder stecken (settings.visionModel) */
  visionModel?: string;
  isSubagent?: boolean;
  /** Pause vor einem neuen Versuch nach Verbindungsabbruch (Standard 5 s) */
  retryDelayMs?: number;
  /** Denken für diesen Agenten, sonst config.reasoning */
  reasoning?: "on" | "off";
  /** Kontextfenster des Modells in Tokens (num_ctx); sonst PROLETARIA_CONTEXT_TOKENS bzw. 8192 */
  contextTokens?: number;
}
