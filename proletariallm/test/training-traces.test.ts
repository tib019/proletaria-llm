import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { mergeSettings } from "@/config/settings";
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
// Zusammengesetzt, damit hier selbst nichts wie ein echter Schlüssel aussieht
const x = (n: number) => "a1B2".repeat(20).slice(0, n);
const FAKE: Record<string, string> = {
  "nach Zeilenumbruch": `KEY:\n${"ghp"}_${x(36)}`, "nach Tab": `1\t${"sk"}-${x(30)}`, "mit Vorsilbe": `MY_${"ghp"}_${x(36)}`,
  "Hugging Face": `${"hf"}_${x(34)}`, Google: `${"AIza"}${x(35)}`, Stripe: `${"sk"}_live_${x(24)}`, npm: `${"npm"}_${x(36)}`, GitLab: `${"glpat"}-${x(20)}`,
  Slack: `${"xapp"}-1-${x(20)}`, JWT: `${"eyJ"}${x(12)}.${"eyJ"}${x(12)}.${x(20)}`, PGP: `-----BEGIN PGP ${"PRIVATE"} KEY BLOCK-----`,
  "Adresse mit Passwort": `postgres://tobi:${x(10)}@localhost/db`, "Passwort im Code": `const password = "${x(12)}";`, "Passwort in .env": `A=1\nDB_PASSWORD=${x(12)}`
};
for (const [name, secret] of Object.entries(FAKE)) test(`erkennt Zugangsdaten: ${name}`, async () => {
  const file = join(await tempDir(), "v.jsonl");
  const collector = new TraceCollector(file, () => undefined);
  collector.hold(trace(secret)); collector.passed("T01", "abc");
  expect(existsSync(file)).toBe(false);
});
test("gewöhnlicher Code wird nicht für Zugangsdaten gehalten", async () => {
  const file = join(await tempDir(), "v.jsonl");
  const collector = new TraceCollector(file, () => undefined);
  collector.hold(trace('const token = readToken();\npassword: string;\nconst apiKey = process.env.API_KEY;\nfetch("http://localhost:8080/v1");\nTOKEN=$TOKEN\nAPI_KEY=process.env.API_KEY\nSECRET=os.getenv("SECRET")\nMAX_TOKEN=100000000\nconst t = { token: "identifier" };\nhttps://example.com:443?mail=a@b.de'));
  collector.passed("T01", "abc");
  expect(existsSync(file)).toBe(true);
});
test("großer Text bremst die Prüfung nicht aus", async () => {
  const collector = new TraceCollector(join(await tempDir(), "v.jsonl"), () => undefined);
  const started = Date.now();
  collector.hold(trace("A_".repeat(100_000))); collector.passed("T01", "abc");
  expect(Date.now() - started).toBeLessThan(2000);
}, 30_000);
test("einmal abgeschaltet bleibt abgeschaltet", () => {
  expect(mergeSettings({ collectTraces: false }, { collectTraces: true }).collectTraces).toBe(false);
  expect(mergeSettings({ collectTraces: true }, { collectTraces: false }).collectTraces).toBe(false);
  expect(mergeSettings({}, {}).collectTraces).toBeUndefined();
});
test("Schreibfehler hält den Plan nicht auf", async () => {
  const blocked = join(await tempDir(), "datei"); await writeFile(blocked, "x"); const notices: string[] = [];
  const collector = new TraceCollector(join(blocked, "v.jsonl"), (t) => notices.push(t));
  collector.hold(trace()); collector.passed("T01", "abc");
  expect(notices[0]).toContain("nicht gespeichert");
});

const F = "```";
const PLAN = `# T01 – Datei\n${F}bash\ngit add a.ts\ngit commit -m "feat: a"\n${F}\n`;
async function planRun(collect: boolean, options: { elsewhere?: boolean; cutOff?: boolean } = {}) {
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
      if (messages.some((m) => m.role === "tool")) return say({ content: "Geschrieben." }, options.cutOff ? "length" : "stop");
      return say({ tool_calls: [{ index: 0, id: "c1", function: { name: "write", arguments: JSON.stringify({ file_path: "a.ts", content: "export const a = 1;\n" }) } }] }, "tool_calls");
    }
  });
  const runtime = await createAppRuntime(options.elsewhere ? await tempDir() : cwd, { providerId: "openai-compatible", baseUrl: `http://localhost:${server.port}/v1`, model: "attrappe", home, fresh: true });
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
test("Abschalten gilt auch, wenn der Plan aus einem anderen Ordner gestartet wird", async () => {
  expect(existsSync(await planRun(false, { elsewhere: true }))).toBe(false);
}, 60_000);
test("abgeschnittener Lauf wird kein Trainingsbeispiel", async () => {
  expect(existsSync(await planRun(true, { cutOff: true }))).toBe(false);
}, 60_000);
