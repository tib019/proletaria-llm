import { checkpointRuntime } from "@/persistence/session";
import { createAppRuntime, shutdownRuntime, type AppRuntime } from "./runtime";

/** Laufzeit samt SessionStart-Hooks, für Terminal und Programm gleich. */
export async function openRuntime(cwd: string, overrides?: Parameters<typeof createAppRuntime>[1]): Promise<AppRuntime> {
  const runtime = await createAppRuntime(cwd, overrides);
  const source = runtime.resumed ? "resume" : "startup";
  const start = await runtime.hooks.run("SessionStart", { session_id: runtime.sessionStore.getState().id, cwd: runtime.runtimeContext.cwd, source }, source);
  if (start.additionalContext.length) runtime.systemPrompt += `\n\n# Sitzungskontext\n${start.additionalContext.join("\n")}`;
  return runtime;
}

export async function closeRuntime(runtime: AppRuntime): Promise<void> {
  await checkpointRuntime(runtime);
  await shutdownRuntime(runtime);
}
