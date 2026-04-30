import type { ProviderAdapter } from "@/provider/core/contracts";
import type { RuntimeContext } from "@/core/context";
import type { ToolRegistry } from "@/runtime/tools";
import type { Store } from "@/state/store";
import type { AppState } from "@/state/app/types";
import type { SessionState } from "@/state/session/types";

export interface AgentTurnInput {
  prompt: string;
  systemPrompt?: string;
}

export interface AgentTurnResult {
  assistantText: string;
}

export interface AgentExecutionContext {
  provider: ProviderAdapter;
  toolRegistry: ToolRegistry;
  appStore: Store<AppState>;
  sessionStore: Store<SessionState>;
  runtimeContext: RuntimeContext;
}
