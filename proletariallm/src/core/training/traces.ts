import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { ToolDefinition } from "@/runtime/tools";
import type { RuntimeMessage } from "@/shared/types";

export interface TraceInput { taskId: string; repo: string; model: string; system: string; tools: ToolDefinition[]; messages: RuntimeMessage[]; compacted: boolean }
export interface TrainingMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_calls?: Array<{ id: string; type: "function"; function: { name: string; arguments: Record<string, unknown> } }>;
  tool_call_id?: string;
}

/** Zugangsdaten gehören nicht ins Training: Das Modell könnte sie später wörtlich ausgeben. */
const SECRETS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----/,
  /(?<![A-Za-z0-9])(?:sk-[\w-]{20,}|gh[pousr]_\w{30,}|github_pat_\w{30,}|A[KS]IA[0-9A-Z]{16}|xox[abprs]-[\w-]{10,}|xapp-[\w-]{20,}|hf_[A-Za-z0-9]{30,}|AIza[\w-]{35}|GOCSPX-[\w-]{20,}|ya29\.[\w-]{20,}|(?:sk|rk)_(?:live|test)_\w{20,}|whsec_\w{20,}|npm_\w{36}|glpat-[\w-]{20,}|sb_secret_[\w-]{20,}|eyJ[\w-]{8,}\.eyJ[\w-]+\.[\w-]{10,})/,
  /hooks\.slack\.com\/services\/[\w/]{20,}/,
  // Adresse mit Passwort, Zuweisung im Code, Zeile in einer .env – Platzhalter wie $NAME oder <hier> zählen nicht
  /:\/\/[^\s/:@?#"'`]+:[^\s/@?#"'`$<{]+@/,
  /(?:password|passwd|passwort)["']?\s*[:=]\s*["'][^"'\s$<{]{8,}["']/i,
  /(?:secret|token|api[_-]?key)["']?\s*[:=]\s*["'](?=[^"']*\d)[^"'\s$<{]{8,}["']/i,
  /(?:PASSWORD|SECRET|TOKEN|API_KEY|ACCESS_KEY)=(?!process\.env|import\.meta|os\.|\d+(?:\s|$))[^\s$"'<{]{8,}/
];

export function toTrainingMessages(system: string, messages: RuntimeMessage[]): TrainingMessage[] {
  const visible = messages.filter((m) => m.metadata?.visibility !== "hidden_from_model");
  return [{ role: "system", content: system }, ...visible.flatMap((message): TrainingMessage[] => {
    const content = message.parts.flatMap((p) => (p.type === "text" ? [p.text] : p.type === "image" ? ["[Bild]"] : [])).join("\n");
    const calls = message.parts.flatMap((p) => (p.type === "tool_call" ? [{ id: p.toolCallId, type: "function" as const, function: { name: p.toolName, arguments: p.input } }] : []));
    const results = message.parts.flatMap((p): TrainingMessage[] => (p.type === "tool_result" ? [{ role: "tool", tool_call_id: p.toolCallId, content: p.output }] : []));
    return [...(content || calls.length ? [{ role: message.role, content, ...(calls.length ? { tool_calls: calls } : {}) }] : []), ...results];
  })];
}

/** Merkt sich je Aufgabe den letzten Versuch und schreibt ihn erst, wenn die Aufgabe bestanden ist. */
export class TraceCollector {
  private readonly open = new Map<string, TraceInput>();

  constructor(private readonly file: string, private readonly notice: (text: string) => void) {}

  hold(trace: TraceInput): void { this.open.set(trace.taskId, trace); }

  drop(taskId: string): void { this.open.delete(taskId); }

  passed(taskId: string, commit: string): void {
    const trace = this.open.get(taskId);
    this.open.delete(taskId);
    if (!trace) return;
    try {
      let secret = false;
      const line = JSON.stringify({
        messages: toTrainingMessages(trace.system, trace.messages),
        tools: trace.tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.inputSchema ?? { type: "object", properties: {} } } })),
        meta: { task: taskId, repo: trace.repo, commit, model: trace.model, compacted: trace.compacted, at: new Date().toISOString() }
      }, (_key, value: unknown) => {
        // Den echten Text prüfen: In der fertigen Zeile stünde vor einem Schlüssel am Zeilenanfang das „n“ aus „\\n“
        if (typeof value === "string" && SECRETS.some((pattern) => pattern.test(value))) secret = true;
        return value;
      });
      if (secret) { this.notice(`${taskId}: Verlauf nicht fürs Training gespeichert, er enthält Zugangsdaten.`); return; }
      mkdirSync(dirname(this.file), { recursive: true });
      appendFileSync(this.file, `${line}\n`);
    } catch (error) {
      // Der Plan ist wichtiger als die Sammlung
      this.notice(`Verlauf nicht gespeichert: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  clear(): void { this.open.clear(); }
}
