import { resolvePath } from "@/runtime/tools/core/util";
import type { AppRuntime } from "./runtime";

/** Eigene Befehle und Skills („/name args“) in den Auftrag für den Agenten übersetzen; alles andere bleibt, wie es ist. */
export async function resolvePrompt(runtime: Pick<AppRuntime, "commands" | "services">, raw: string): Promise<string> {
  if (!raw.startsWith("/")) return raw;
  const [name, ...rest] = raw.slice(1).split(/\s+/);
  const args = rest.join(" ");
  const command = runtime.commands.find((c) => c.name === name);
  if (command) return command.body.includes("$ARGUMENTS") ? command.body.replaceAll("$ARGUMENTS", args) : `${command.body}\n\n${args}`.trim();
  const skill = await runtime.services.skills?.load(name);
  if (!skill) throw new Error(`Unbekannter Befehl /${name}.`);
  return `Lade zuerst den Skill ${skill.summary.name} mit dem Tool skill und arbeite dann danach.\n\n${args}`.trim();
}

/** „/plan datei [T04-T06]“ */
export async function runPlanCommand(runtime: Pick<AppRuntime, "runtimeContext" | "services">, args: string): Promise<void> {
  const match = /^(.*?)(?:\s+([A-Z]{0,3}\d+(?:-[A-Z]{0,3}\d+)?))?$/i.exec(args.trim());
  const file = match?.[1].replace(/^["']|["']$/g, "");
  if (!file) throw new Error("Aufruf: /plan <datei> [T04-T06]");
  await runtime.services.runPlan!({ planPath: resolvePath(runtime.runtimeContext.cwd, file), range: match?.[2] });
}
