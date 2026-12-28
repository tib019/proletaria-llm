import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { runProcess } from "@/runtime/tools/core/util";

export interface Workspace { repo: string; path: string; branch: string; target: string }
export type MergeResult = { ok: true } | { ok: false; reason: "offene_aenderungen" | "anderer_branch" | "konflikt" };

async function git(cwd: string, ...args: string[]): Promise<string> {
  const r = await runProcess("git", ["-C", cwd, ...args], { timeoutMs: 120_000 });
  if (r.code !== 0) throw new Error(`git ${args[0]}: ${r.stderr.trim() || r.stdout.trim()}`);
  return r.stdout.trim();
}
const SAFE = /^[a-z0-9-]{1,60}$/;

export async function createWorkspace(options: { repo: string; root: string; agent: string; job: string }): Promise<Workspace> {
  const { repo, root, agent, job } = options;
  if (!SAFE.test(agent) || !SAFE.test(job)) throw new Error("Ungültige Kennung für den Workspace.");
  const target = await git(repo, "symbolic-ref", "--short", "HEAD").catch(() => { throw new Error("Im Projekt ist kein Branch ausgecheckt."); });
  const path = join(root, "workspaces", agent, job);
  const branch = `firma/${agent}/${job}`;
  await mkdir(dirname(path), { recursive: true });
  await git(repo, "worktree", "add", "-b", branch, path, "HEAD");
  return { repo, path, branch, target };
}

export async function acceptWorkspace(ws: Workspace): Promise<MergeResult> {
  if (await git(ws.path, "status", "--porcelain")) return { ok: false, reason: "offene_aenderungen" };
  if (await git(ws.repo, "status", "--porcelain", "--untracked-files=no")) return { ok: false, reason: "offene_aenderungen" };
  if ((await git(ws.repo, "symbolic-ref", "--short", "HEAD").catch(() => "")) !== ws.target) return { ok: false, reason: "anderer_branch" };
  try { await git(ws.repo, "merge", "--no-ff", "--no-edit", ws.branch); }
  catch (error) {
    if (!(await git(ws.repo, "ls-files", "--unmerged"))) throw error;
    await git(ws.repo, "merge", "--abort");
    return { ok: false, reason: "konflikt" };
  }
  await discardWorkspace(ws);
  return { ok: true };
}

export async function discardWorkspace(ws: Workspace): Promise<void> {
  await git(ws.repo, "worktree", "remove", "--force", ws.path);
  await git(ws.repo, "branch", "-D", ws.branch);
}
