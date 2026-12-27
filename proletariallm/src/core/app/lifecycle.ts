import { homedir } from "node:os";
import { join } from "node:path";
import { checkpointRuntime } from "@/persistence/session";
import { createAppRuntime, shutdownRuntime, type AppRuntime } from "./runtime";
import { ensureTrust, UntrustedFolder, type AskTrust } from "./trust";

/**
 * Laufzeit samt SessionStart-Hooks, für Terminal und Programm gleich.
 * Fragt zuerst nach dem Vertrauen: createAppRuntime führt schon Programme aus dem Ordner aus.
 */
export async function openRuntime(cwd: string, ask: AskTrust, overrides?: Parameters<typeof createAppRuntime>[1]): Promise<AppRuntime> {
  const home = overrides?.home ?? join(homedir(), ".proletaria");
  if (!(await ensureTrust(cwd, ask, join(home, "trusted.json")))) throw new UntrustedFolder();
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
