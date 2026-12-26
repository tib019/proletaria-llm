import { expect, test } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { PlanEvent } from "@/core/plan/events";
import { runPlan, type AgentJob, type PlanDeps } from "@/core/plan/runner";
import { runProcess } from "@/runtime/tools/core/util";
import { tempDir } from "../helpers";

const F = "```";
const PLAN = `# T01 – Erste Datei\n${F}bash\ngit add a.ts\ngit commit -m "feat: a"\n${F}\n## Prüfung\n${F}bash\nbun test\n${F}\n`;

async function setup(over: Partial<PlanDeps> = {}) {
  const repo = await tempDir();
  await mkdir(repo, { recursive: true });
  const git = (...args: string[]) => runProcess("git", ["-C", repo, ...args]);
  await git("init", "-q"); await git("config", "user.name", "t"); await git("config", "user.email", "t@example.invalid");
  await writeFile(join(repo, "PLAN.md"), PLAN);
  await git("add", "."); await git("commit", "-qm", "start");
  const events: PlanEvent[] = [];
  let version = 0;
  const deps: PlanDeps = {
    runAgent: async (job: AgentJob) => {
      if (job.role === "pruefer") return "URTEIL: OK";
      await writeFile(join(repo, "a.ts"), `export const a = ${version += 1};\n`);
      return "fertig";
    },
    runCommand: async () => ({ ok: true, output: "" }),
    log: () => undefined,
    onEvent: (event) => events.push(event),
    ...over
  };
  return { repo, git, events, deps, run: () => runPlan({ planPath: join(repo, "PLAN.md"), cwd: repo }, deps) };
}
const short = (events: PlanEvent[]) => events.map((e) => (e.type === "phase" ? `${e.phase} ${e.attempt}` : e.type === "end" ? `end ${e.outcome}` : e.type));

test("ein glatter Lauf meldet Start, Phasen, Commit und Ende", async () => {
  const { run, events, git } = await setup();
  expect((await run()).ok).toBe(true);
  expect(short(events)).toEqual(["start", "umsetzen 0", "pruefen 0", "begutachten 0", "done", "end done"]);
  expect(events[0]).toMatchObject({ tasks: [{ id: "T01", title: "Erste Datei" }] });
  const head = (await git("rev-parse", "--short", "HEAD")).stdout.trim();
  expect(events.find((e) => e.type === "done")).toMatchObject({ task: "T01", commit: head });
});
test("ein Einwand wird gemeldet, danach kommt die Korrektur", async () => {
  let reviews = 0;
  const { run, events, repo, deps } = await setup();
  const original = deps.runAgent;
  deps.runAgent = async (job) => (job.role === "pruefer" && (reviews += 1) === 1 ? "a.ts: falscher Wert\nURTEIL: NACHBESSERN" : original(job));
  await run();
  expect(repo).toBeTruthy();
  expect(short(events)).toEqual(["start", "umsetzen 0", "pruefen 0", "begutachten 0", "problem", "umsetzen 1", "pruefen 1", "begutachten 1", "done", "end done"]);
  expect(events.find((e) => e.type === "problem")).toMatchObject({ task: "T01", text: expect.stringContaining("falscher Wert") });
});
test("Anhalten während der letzten Prüfung ist eine Unterbrechung, der nächste Start macht weiter", async () => {
  let stopped = false;
  let checks = 0;
  const { run, events, deps } = await setup({ aborted: () => stopped });
  deps.runCommand = async () => { checks += 1; stopped = checks === 3; return { ok: false, output: "rot" }; };
  expect((await run()).report).toContain("Unterbrochen bei T01");
  expect(short(events).at(-1)).toBe("end stopped");
  stopped = false;
  deps.runCommand = async () => ({ ok: true, output: "" });
  expect((await run()).ok).toBe(true);
});
test("ein abgelehnter Start nennt den Grund als Ende", async () => {
  const { run, events, repo } = await setup();
  await writeFile(join(repo, "fremd.txt"), "x");
  expect((await run()).ok).toBe(false);
  expect(short(events)).toEqual(["end failed"]);
  expect(events[0]).toMatchObject({ report: expect.stringContaining("fremd.txt") });
});
