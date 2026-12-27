import { expect, test } from "bun:test";
import { UiHub, type HubDeps } from "@/client/web/hub";
import { emptyState, type UiAnalysis } from "@/client/web/state";
import { createToolServices } from "@/runtime/tools";

const TEXT = "Ein Text, der lang genug ist.";
const RUNNING: UiAnalysis = { text: TEXT, running: true, startedAt: 1, phase: "narrative", outcome: null, error: "", raw: "", narratives: [], frames: [], topics: [], redFlags: [], sentiment: "" };

function setup(analyze?: HubDeps["antiKi"]["analyze"]) {
  let calls = 0;
  const started: string[] = [];
  let release = () => {};
  const agent = new Promise<void>((done) => { release = done; });
  const hub = new UiHub({
    services: createToolServices(),
    runTurn: () => agent, items: () => [], status: () => emptyState().status,
    newSession: async () => undefined, openSession: async () => undefined, setMode: () => undefined, setReasoning: () => undefined,
    plans: async () => [], plan: async () => { throw new Error("Plan nicht gefunden"); }, runPlan: async () => undefined, sessions: async () => [],
    info: () => ({ skills: [], commands: [], agents: [], tools: [], plugins: [], mcp: [], hooks: 0, guard: true }),
    design: {} as HubDeps["design"],
    startDatabase: async () => { started.push("db"); },
    antiKi: {
      read: async () => ({}),
      analyze: async (...args) => {
        calls += 1;
        if (analyze) return analyze(...args);
        const [text, , signal, onChange] = args;
        onChange({ ...RUNNING, text });
        await new Promise<void>((done) => signal.addEventListener("abort", () => done()));
        onChange({ ...RUNNING, text, running: false, phase: null, outcome: "stopped" });
      }
    }
  });
  return { hub, release, started, calls: () => calls };
}
const start = { type: "analyze", text: TEXT, counter: false } as const;
const until = async (check: () => boolean) => { for (let i = 0; i < 200 && !check(); i += 1) await Bun.sleep(5); expect(check()).toBe(true); };

test("während einer Analyse startet weder Auftrag noch Plan noch Sitzungswechsel", async () => {
  const { hub } = setup();
  await hub.handle(start);
  expect(hub.busy).toBe(true);
  for (const message of [{ type: "send", text: "x" }, { type: "start_plan", file: "a", digest: "b" }, { type: "new_session" }, start] as const) {
    await expect(hub.handle(message)).rejects.toThrow("Eine Analyse läuft noch.");
  }
});
test("während der Agent arbeitet, startet keine Analyse", async () => {
  const { hub, release, calls } = setup();
  await hub.handle({ type: "send", text: "x" });
  await expect(hub.handle(start)).rejects.toThrow("Der Agent arbeitet noch.");
  release();
  expect(calls()).toBe(0);
});
test("stop hält die Analyse an", async () => {
  const { hub } = setup();
  await hub.handle(start);
  await hub.handle({ type: "stop" });
  await until(() => !hub.busy);
  expect(hub.snapshot().analysis?.outcome).toBe("stopped");
});
test("wer neu lädt, sieht den Stand; ein Sitzungswechsel behält das Ergebnis", async () => {
  const { hub } = setup();
  const seen: UiAnalysis[] = [];
  hub.subscribe((e) => { if (e.type === "analysis") seen.push(e.analysis); });
  await hub.handle(start);
  expect(hub.snapshot().analysis).toEqual(seen.at(-1)!);
  await hub.handle({ type: "stop" });
  await until(() => !hub.busy);
  await hub.handle({ type: "new_session" });
  expect(hub.snapshot().analysis).toEqual(seen.at(-1)!);
});
test("zu kurzer und zu langer Text werden abgelehnt", async () => {
  const { hub, calls } = setup();
  for (const text of ["a".repeat(19), `${" ".repeat(30)}kurz`, "a".repeat(8001)]) await expect(hub.handle({ ...start, text })).rejects.toThrow("Zeichen");
  expect(calls()).toBe(0);
});
test("wirft analyze unerwartet, bleibt nichts als laufend stehen", async () => {
  const { hub } = setup(async (_t, _c, _s, onChange) => { onChange(RUNNING); throw new Error("Absturz"); });
  await hub.handle(start);
  await until(() => !hub.busy);
  expect(hub.snapshot().analysis).toMatchObject({ running: false, outcome: "failed", error: "Absturz" });
});
test("die Datenbank startet auf Wunsch, auch wenn der Agent arbeitet", async () => {
  const { hub, started, release } = setup();
  await hub.handle({ type: "send", text: "x" });
  await hub.handle({ type: "start_database" });
  release();
  expect(started).toEqual(["db"]);
});
