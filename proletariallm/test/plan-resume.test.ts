import { describe, expect, test } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { QueryEngine } from "@/core/agent";
import { parsePlan, selectTasks } from "@/core/plan/parse";
import { runPlan, type AgentJob, type PlanDeps } from "@/core/plan/runner";
import type { ProviderAdapter, ProviderStreamEvent } from "@/provider/core/contracts";
import { createToolRegistry, createToolServices } from "@/runtime/tools";
import { runProcess } from "@/runtime/tools/core/util";
import { createAppState } from "@/state/app";
import { createSessionState } from "@/state/session";
import { createStore } from "@/state/store";
import { asSessionId } from "@/shared/types";
import { tempDir } from "./helpers";

const F = "```";
const PLAN = `# T01 – Datei\n${F}ts\nexport const a = 1;\n${F}\n${F}bash\ngit add src\ngit commit -m "feat: a"\n${F}\n`;

async function project() {
  const repo = await tempDir();
  await mkdir(join(repo, "src"));
  await writeFile(join(repo, "PLAN.md"), PLAN);
  const git = (...args: string[]) => runProcess("git", ["-C", repo, ...args]);
  await git("init", "-q"); await git("config", "user.name", "t"); await git("config", "user.email", "t@example.invalid"); await git("config", "core.autocrlf", "false");
  await git("add", "."); await git("commit", "-qm", "start");
  const subjects = async () => (await git("log", "--format=%s")).stdout.trim().split("\n");
  return { repo, git, subjects, options: { planPath: join(repo, "PLAN.md"), cwd: repo } };
}
const deps = (runAgent: PlanDeps["runAgent"]): PlanDeps => ({ runAgent, runCommand: async () => ({ ok: true, output: "" }), log: () => undefined });
const finish = async (job: AgentJob) => { if (job.role === "umsetzer") await writeFile(join(job.repo, "src/a.ts"), "export const a = 1;\n"); return "URTEIL: OK"; };

describe("Unterbrochener Plan", () => {
  test("Absturz mitten in der Aufgabe endet sauber, der nächste Start macht dort weiter", async () => {
    const p = await project();
    const crash = await runPlan(p.options, deps(async (job) => { await writeFile(join(job.repo, "src/a.ts"), "halb"); throw new Error("The operation timed out."); }));
    expect(crash.ok).toBe(false);
    expect(crash.report).toContain("Unterbrochen bei T01");
    const prompts: string[] = [];
    const again = await runPlan(p.options, deps((job) => { prompts.push(job.prompt); return finish(job); }));
    expect(again.done).toEqual(["T01"]);
    expect(prompts[0]).toContain("unterbrochen");
    expect(await p.subjects()).toEqual(["feat: a", "start"]);
  }, 30_000);
  test("Negativ: fremde Änderungen oder ein anderer Stand werden nicht als Fortsetzung genommen", async () => {
    const p = await project();
    await runPlan(p.options, deps(async (job) => { await writeFile(join(job.repo, "src/a.ts"), "halb"); throw new Error("x"); }));
    await writeFile(join(p.repo, "notiz.txt"), "vom Nutzer");
    expect((await runPlan(p.options, deps(finish))).report).toContain("nicht committete Änderungen");
    const q = await project();
    await writeFile(join(q.repo, "src/a.ts"), "vom Nutzer");
    expect((await runPlan(q.options, deps(finish))).report).toContain("nicht committete Änderungen");
  }, 30_000);
});

describe("Verbindung zum Modell", () => {
  const engine = (fail: number, message: string) => {
    let calls = 0;
    const notices: string[] = [];
    const provider: ProviderAdapter = { id: "x", capabilities: { supported: [] }, async *stream(): AsyncIterable<ProviderStreamEvent> { calls += 1; if (calls <= fail) yield { type: "error", message }; else yield { type: "text_delta", text: "da" }; } };
    const e = new QueryEngine({ provider, toolRegistry: createToolRegistry([]), appStore: createStore(createAppState()), sessionStore: createStore(createSessionState(asSessionId("s"), "/")), runtimeContext: { cwd: "/", isGitRepository: false }, services: createToolServices(), retryDelayMs: 1, events: { onNotice: (t) => notices.push(t) } });
    return { e, notices, calls: () => calls };
  };
  test("kurzer Ausfall wird überbrückt", async () => {
    const { e, notices } = engine(2, "The operation timed out.");
    expect((await e.runTurn({ prompt: "x" })).assistantText).toBe("da");
    expect(notices).toHaveLength(2);
  });
  test("Negativ: dauerhafter Ausfall und andere Fehler werden gemeldet", async () => {
    await expect(engine(9, "ECONNREFUSED").e.runTurn({ prompt: "x" })).rejects.toThrow("ECONNREFUSED");
    const other = engine(9, "model not found");
    await expect(other.e.runTurn({ prompt: "x" })).rejects.toThrow("model not found");
    expect(other.calls()).toBe(1);
  });
});

describe("Erledigt, unterbrochen, ausgewählt", () => {
  const bash = (...lines: string[]) => `${F}bash\n${lines.join("\n")}\n${F}\n`;
  const add = (id: string, commit: string) => `# ${id} – Schritt ${id}\n${bash("git add src", commit)}`;
  const write = async (job: AgentJob) => { if (job.role === "umsetzer") await writeFile(join(job.repo, "src", `${job.taskId}.ts`), "x"); return "URTEIL: OK"; };

  test("eine halbe Aufgabe wird nicht unter einem anderen Plan fortgesetzt", async () => {
    const p = await project();
    await writeFile(join(p.repo, "B.md"), PLAN.replaceAll("feat: a", "feat: b"));
    await p.git("add", "."); await p.git("commit", "-qm", "zweiter Plan");
    await runPlan(p.options, deps(async (job) => { await writeFile(join(job.repo, "src/a.ts"), "halb"); throw new Error("x"); }));
    expect((await runPlan({ ...p.options, planPath: join(p.repo, "B.md") }, deps(finish))).report).toContain("nicht committete Änderungen");
    expect((await runPlan(p.options, deps(finish))).done).toEqual(["T01"]);
  }, 30_000);
  test("ohne, mit einfach zitierter und mit mehrzeiliger Commit-Nachricht gilt Erledigtes als erledigt", async () => {
    const p = await project();
    await writeFile(p.options.planPath, add("T01", "") + add("T02", "git commit -m 'feat: zwei'") + add("T03", 'git commit -m "feat: drei\nzweite Zeile\n\nMehr dazu"'));
    await p.git("add", "."); await p.git("commit", "-qm", "plan");
    expect((await runPlan(p.options, deps(write))).done).toEqual(["T01", "T02", "T03"]);
    expect((await p.subjects()).slice(0, 3)).toEqual(["feat: drei zweite Zeile", "feat: zwei", "feat: T01 Schritt T01"]);
    expect((await runPlan(p.options, deps(write))).report).toContain("schon committet");
  }, 30_000);
  test("Von/Bis folgt der Reihenfolge im Plan, auch bei verschiedenen Buchstaben", () => {
    const tasks = parsePlan(["A1", "A2", "B1", "B2"].map((id) => add(id, "")).join("")).tasks;
    const ids = (range: string) => selectTasks(tasks, range).map((t) => t.id);
    expect([ids("A1-A2"), ids("B1"), ids("A2-B1"), ids("C1"), ids("b1-b2")]).toEqual([["A1", "A2"], ["B1"], ["A2", "B1"], [], ["B1", "B2"]]);
    const plain = parsePlan(["T01", "T02", "T03"].map((id) => add(id, "")).join("")).tasks;
    expect(["2", "T2-3", "T02-T09", "1-2"].map((r) => selectTasks(plain, r).map((t) => t.id))).toEqual([["T02"], ["T02", "T03"], ["T02", "T03"], ["T01", "T02"]]);
  });
});
