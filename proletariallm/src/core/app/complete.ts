import { QueryEngine } from "@/core/agent/queryEngine";
import { createToolRegistry, createToolServices } from "@/runtime/tools";
import { asSessionId } from "@/shared/types";
import { createSessionState } from "@/state/session";
import { createStore } from "@/state/store";
import type { AppRuntime } from "./runtime";

/** Eine Frage ans Modell ohne Werkzeuge und ohne Verlauf. */
export async function complete(runtime: Pick<AppRuntime, "appStore" | "providerRegistry" | "runtimeContext" | "contextTokens">, system: string, prompt: string, signal?: AbortSignal): Promise<string> {
  const { appStore, providerRegistry, runtimeContext, contextTokens } = runtime;
  const engine = new QueryEngine({
    provider: providerRegistry.get(appStore.getState().config.providerId),
    toolRegistry: createToolRegistry([]),
    appStore,
    sessionStore: createStore(createSessionState(asSessionId(crypto.randomUUID()), runtimeContext.cwd, runtimeContext.projectRoot)),
    runtimeContext,
    services: createToolServices({ signal }),
    systemPrompt: system,
    maxTurns: 2,
    isSubagent: true,
    reasoning: "off",
    contextTokens
  });
  const result = await engine.runTurn({ prompt });
  if (result.stoppedBy === "aborted") throw new Error("Vom Nutzer angehalten.");
  return result.assistantText;
}
