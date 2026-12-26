import { expect, test } from "bun:test";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { AntiKi, type AntiKiClient } from "@/client/web/anti-ki";
import type { UiAnalysis } from "@/client/web/state";
import { McpClient } from "@/runtime/mcp";
import { tempDir } from "../helpers";

const TOOLS = ["analyze_narratives", "generate_counter_narrative", "network_narratives", "network_posts", "network_graph", "network_coordination", "sources", "rag_search"];
type Answer = unknown | ((args: Record<string, unknown>) => unknown);

function setup(answers: Record<string, Answer>, tools = TOOLS) {
  const log: string[] = [];
  let open = 0;
  const service = new AntiKi((): AntiKiClient => {
    let reject: (e: Error) => void = () => undefined;
    const closed = new Promise<never>((_, no) => { reject = no; });
    closed.catch(() => undefined);
    return {
      tools: tools.map((name) => ({ name })),
      connect: async () => { open += 1; },
      close: () => { open -= 1; reject(new Error("MCP-Server beendet")); },
      call: async (tool, args) => {
        log.push(`${tool} ${JSON.stringify(args)}`);
        const answer = answers[tool];
        const value = await Promise.race([closed, typeof answer === "function" ? answer(args) : answer]);
        return { content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value) }] };
      }
    };
  });
  return { service, log, open: () => open };
}
async function analyze(service: AntiKi, counter = false, signal = new AbortController().signal) {
  const seen: UiAnalysis[] = [];
  await service.analyze("Ein Text, der lang genug ist.", counter, signal, (a) => seen.push(a));
  return { seen, last: seen.at(-1)! };
}
const reasonOf = (work: Promise<unknown>) => work.then(() => "ok", (e: { reason?: string }) => e.reason);

test("Abfragen gehen mit geprüften Werten an das passende Werkzeug, ein Prozess für alle", async () => {
  const { service, log, open } = setup({ network_graph: { topics: [] }, network_coordination: { clusters: [] }, rag_search: { articles: [] } });
  await service.read("graph", new URLSearchParams("limit=99999"));
  await service.read("clusters", new URLSearchParams("hours=24&size=abc"));
  await service.read("search", new URLSearchParams("query=Mieten"));
  expect(log).toEqual(['network_graph {"limit":200}', 'network_coordination {"time_window_hours":24,"min_cluster_size":3}', 'rag_search {"query":"Mieten","limit":20}']);
  expect(open()).toBe(1);
});
test("Gründe: nicht eingerichtet, zu alt, Datenbank aus", async () => {
  expect(await reasonOf(new AntiKi().read("graph", new URLSearchParams()))).toBe("missing");
  expect(await reasonOf(setup({}, ["rag_stats"]).service.read("graph", new URLSearchParams()))).toBe("outdated");
  const off = setup({ network_graph: { error: "ServiceUnavailable: Couldn't connect to localhost:7687" }, sources: { error: "ValueError: x" } });
  expect(await reasonOf(off.service.read("graph", new URLSearchParams()))).toBe("database");
  expect(await reasonOf(off.service.read("sources", new URLSearchParams()))).toBe("other");
});
test("nach einem Absturz startet die nächste Abfrage einen neuen Prozess", async () => {
  let first = true;
  const { service } = setup({ sources: () => { if (first) { first = false; throw new Error("MCP-Server beendet"); } return { total: 1 }; } });
  expect(await reasonOf(service.read("sources", new URLSearchParams()))).toBe("other");
  expect(await service.read("sources", new URLSearchParams())).toEqual({ total: 1 });
});
test("Analyse: erst die Narrative, dann je Narrativ das Gegennarrativ", async () => {
  const { service, log, open } = setup({
    analyze_narratives: { narratives: [{ label: "A", confidence: 0.9, evidence: "E" }, { label: "B", confidence: 0.3 }], frames: ["F"], topics: ["T"], red_flags: ["R"], sentiment: "negativ" },
    generate_counter_narrative: { counter_narrative: "G", key_facts: ["K"], sources: ["Behauptet"], archive: [{ text: "Artikel", url: "https://a", source: "nd", timestamp: null }] }
  });
  const { seen, last } = await analyze(service, true);
  expect(seen.some((a) => a.running && a.phase === "gegennarrative" && a.narratives.length === 2)).toBe(true);
  expect(last).toMatchObject({ running: false, outcome: "done", phase: null, frames: ["F"], redFlags: ["R"], sentiment: "negativ" });
  expect(last.narratives[0]!.counter).toEqual({ text: "G", facts: ["K"], claimed: ["Behauptet"], archive: [{ text: "Artikel", url: "https://a", source: "nd", timestamp: null }] });
  expect(last.narratives[1]!.counter).toBeNull();
  expect(log.filter((l) => l.startsWith("generate"))).toHaveLength(1);
  expect(open()).toBe(0);
});
test("falsch gebaute Modellantworten stürzen nicht ab und erfinden nichts", async () => {
  const odd = setup({ analyze_narratives: { narratives: ["nur Text", { label: 5 }, null, { label: "Ok", confidence: "hoch" }], frames: "eins", topics: null, red_flags: [{ name: "x" }] } });
  const { last } = await analyze(odd.service);
  expect(last.narratives.map((n) => [n.label, n.confidence])).toEqual([["nur Text", null], ["Ok", null]]);
  expect([last.frames, last.topics, last.outcome]).toEqual([["eins"], [], "done"]);
  const raw = await analyze(setup({ analyze_narratives: { raw_analysis: "Ich denke …", parse_error: true } }).service);
  expect(raw.last).toMatchObject({ outcome: "failed", raw: "Ich denke …" });
});
test("Modell nicht erreichbar: Fehler statt leerem Ergebnis", async () => {
  for (const raw_analysis of ["", "[LLM-Fehler: Connection refused]"]) {
    const { last } = await analyze(setup({ analyze_narratives: { raw_analysis, parse_error: true } }).service);
    expect(last).toMatchObject({ outcome: "failed", raw: "" });
    expect(last.error).toContain("Modell");
  }
});
test("Anhalten beendet den Prozess und behält das Gefundene", async () => {
  const stop = new AbortController();
  const { service, open } = setup({ analyze_narratives: { narratives: [{ label: "A", confidence: 0.9 }] }, generate_counter_narrative: () => { stop.abort(); return new Promise(() => undefined); } });
  const { last } = await analyze(service, true, stop.signal);
  expect(last).toMatchObject({ running: false, outcome: "stopped", error: "" });
  expect(last.narratives[0]!.label).toBe("A");
  expect(open()).toBe(0);
});
test("startet anti-ki nicht, steht der Grund da", async () => {
  const service = new AntiKi(() => ({ tools: [], error: "spawn python ENOENT", connect: async () => undefined, close: () => undefined, call: async () => ({}) }));
  const error = await service.read("graph", new URLSearchParams()).catch((e: Error & { reason: string }) => e) as Error & { reason: string };
  expect([error.reason, error.message]).toEqual(["other", "anti-ki startet nicht: spawn python ENOENT"]);
});
test("clone startet einen eigenen Prozess, und close des Originals beendet beide", async () => {
  const dir = await tempDir();
  const script = join(dir, "server.ts");
  await writeFile(script, `
    for await (const line of console) {
      const { id, method } = JSON.parse(line);
      if (id === undefined) continue;
      const result = method === "tools/list" ? { tools: [{ name: "pid" }] } : { content: [{ type: "text", text: String(process.pid) }] };
      console.log(JSON.stringify({ jsonrpc: "2.0", id, result }));
    }`);
  const original = new McpClient("test", { command: process.execPath, args: ["run", script] }, dir);
  const copy = original.clone();
  await Promise.all([original.connect(), copy.connect()]);
  const pid = async (client: McpClient) => (await client.call("pid", {})).content?.[0]?.text;
  expect(await pid(original)).not.toBe(await pid(copy));
  original.close();
  expect(await pid(original).catch(() => "zu")).toBe("zu");
  expect(await pid(copy).catch(() => "zu")).toBe("zu");
});
