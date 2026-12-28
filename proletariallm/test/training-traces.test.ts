import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createAppRuntime, shutdownRuntime } from "@/core/app/runtime";
import { TraceCollector, toTrainingMessages, type TraceInput } from "@/core/training/traces";
import { runProcess } from "@/runtime/tools/core/util";
import type { RuntimeMessage } from "@/shared/types";
import { tempDir } from "./helpers";

const message = (role: string, parts: unknown[]) => ({ id: "1", role, createdAt: "", parts }) as unknown as RuntimeMessage;
const history = (text = "Baue a") => [
  message("user", [{ type: "text", text }]),
  message("assistant", [{ type: "tool_call", toolName: "write", toolCallId: "c1", input: { file_path: "a.ts" } }]),
  message("tool", [{ type: "tool_result", toolName: "write", toolCallId: "c1", output: "ok" }]),
  message("assistant", [{ type: "text", text: "Fertig." }])
];
const trace = (text?: string): TraceInput => ({ taskId: "T01", repo: "/r", model: "m", system: "S", tools: [], messages: history(text), compacted: false });
const lines = async (file: string) => (await readFile(file, "utf8")).trim().split("\n").map((l) => JSON.parse(l));

test("Verlauf im Format fürs Training", () => {
  expect(toTrainingMessages("S", history())).toEqual([
    { role: "system", content: "S" },
    { role: "user", content: "Baue a" },
    { role: "assistant", content: "", tool_calls: [{ id: "c1", type: "function", function: { name: "write", arguments: { file_path: "a.ts" } } }] },
    { role: "tool", tool_call_id: "c1", content: "ok" },
    { role: "assistant", content: "Fertig." }
  ]);
});
test("nur Bestandenes, nur der letzte Versuch, nur einmal", async () => {
  const file = join(await tempDir(), "training", "verlaeufe.jsonl");
  const collector = new TraceCollector(file, () => undefined);
  collector.hold(trace("erster")); collector.hold(trace("zweiter"));
  expect(existsSync(file)).toBe(false);
  collector.passed("T01", "abc"); collector.passed("T01", "abc"); collector.passed("T02", "def");
  const saved = await lines(file);
  expect(saved).toHaveLength(1);
  expect(saved[0].messages[1].content).toBe("zweiter");
  expect(saved[0].meta).toMatchObject({ task: "T01", commit: "abc", repo: "/r", compacted: false });
});
test("Zugangsdaten landen nicht in der Sammlung", async () => {
  const file = join(await tempDir(), "v.jsonl"); const notices: string[] = [];
  const collector = new TraceCollector(file, (t) => notices.push(t));
  collector.hold(trace(`Schlüssel: ghp_${"a".repeat(36)}`)); collector.passed("T01", "abc");
  expect(existsSync(file)).toBe(false);
  expect(notices[0]).toContain("Zugangsdaten");
});
test("Schreibfehler hält den Plan nicht auf", async () => {
  const blocked = join(await tempDir(), "datei"); await writeFile(blocked, "x"); const notices: string[] = [];
  const collector = new TraceCollector(join(blocked, "v.jsonl"), (t) => notices.push(t));
  collector.hold(trace()); collector.passed("T01", "abc");
  expect(notices[0]).toContain("nicht gespeichert");
});

const F = "```";
const PLAN = `# T01 – Datei\n${F}bash\ngit add a.ts\ngit commit -m "feat: a"\n${F}\n`;
async function planRun(collect: boolean) {
  const cwd = await tempDir(); const home = await tempDir();
  const git = (...args: string[]) => runProcess("git", ["-C", cwd, ...args]);
  await git("init", "-b", "main"); await git("config", "user.name", "Test"); await git("config", "user.email", "test@example.org");
  await writeFile(join(cwd, "PLAN.md"), PLAN);
  await writeFile(join(cwd, ".mcp.json"), "{}");
  await git("add", "PLAN.md", ".mcp.json"); await git("commit", "-m", "start");
  if (!collect) { await Bun.write(join(cwd, ".proletaria", "settings.json"), JSON.stringify({ collectTraces: false })); }
  // Modellserver als Attrappe: Der Umsetzer schreibt eine Datei, der Prüfer ist zufrieden
  const server = Bun.serve({
    port: 0,
    async fetch(req) {
      const { messages } = (await req.json()) as { messages: Array<{ role: string; content: string }> };
      const say = (delta: unknown, finish_reason: string) => new Response(`data: ${JSON.stringify({ choices: [{ delta, finish_reason }] })}\n\ndata: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
      if (messages[0].content.includes("kritischer, fairer Code-Prüfer")) return say({ content: "URTEIL: OK" }, "stop");
      if (messages.some((m) => m.role === "tool")) return say({ content: "Geschrieben." }, "stop");
      return say({ tool_calls: [{ index: 0, id: "c1", function: { name: "write", arguments: JSON.stringify({ file_path: "a.ts", content: "export const a = 1;\n" }) } }] }, "tool_calls");
    }
  });
  const runtime = await createAppRuntime(cwd, { providerId: "openai-compatible", baseUrl: `http://localhost:${server.port}/v1`, model: "attrappe", home, fresh: true });
  try { expect((await runtime.services.runPlan!({ planPath: join(cwd, "PLAN.md") })).report).toContain("Fertig: T01"); }
  finally { await shutdownRuntime(runtime); server.stop(true); }
  return join(home, "training", "verlaeufe.jsonl");
}
test("Plan-Lauf mit echter Laufzeit speichert den Verlauf des Umsetzers", async () => {
  const saved = await lines(await planRun(true));
  expect(saved).toHaveLength(1);
  expect(saved[0].messages.map((m: { role: string }) => m.role)).toEqual(["system", "user", "assistant", "tool", "assistant"]);
  expect(saved[0].tools.map((t: { function: { name: string } }) => t.function.name)).toContain("run_checks");
  expect(saved[0].meta).toMatchObject({ task: "T01", model: "attrappe" });
}, 60_000);
test("abschaltbar je Projekt", async () => {
  expect(existsSync(await planRun(false))).toBe(false);
}, 60_000);
