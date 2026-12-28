import { expect, test } from "bun:test";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { acceptWorkspace, createWorkspace, discardWorkspace } from "@/core/firma/workspace";
import { runProcess } from "@/runtime/tools/core/util";
import { tempDir } from "../helpers";

const git = async (cwd: string, ...args: string[]) => (await runProcess("git", ["-C", cwd, ...args])).stdout.trim();
async function setup() {
  const repo = await tempDir(); const root = await tempDir();
  await git(repo, "init", "-b", "main");
  await git(repo, "config", "user.name", "Test"); await git(repo, "config", "user.email", "test@example.org"); await git(repo, "config", "core.autocrlf", "false");
  await commit(repo, "eins\n");
  return { repo, root };
}
async function commit(dir: string, text: string) { await writeFile(join(dir, "a.txt"), text); await git(dir, "add", "a.txt"); await git(dir, "commit", "-m", "stand"); }

test("Arbeit bleibt im Workspace, bis sie abgenommen ist", async () => {
  const { repo, root } = await setup();
  const ws = await createWorkspace({ repo, root, agent: "jette", job: "j1" });
  expect(ws).toEqual({ repo, path: join(root, "workspaces", "jette", "j1"), branch: "firma/jette/j1", target: "main" });
  await commit(ws.path, "zwei\n");
  expect(await readFile(join(repo, "a.txt"), "utf8")).toBe("eins\n");
  expect(await acceptWorkspace(ws)).toEqual({ ok: true });
  expect(await readFile(join(repo, "a.txt"), "utf8")).toBe("zwei\n");
  expect(await git(repo, "branch", "--list", "firma/*")).toBe("");
});
test("Konflikt: Projekt bleibt unberührt, Workspace bleibt erhalten", async () => {
  const { repo, root } = await setup();
  const ws = await createWorkspace({ repo, root, agent: "jette", job: "j1" });
  await commit(ws.path, "agent\n"); await commit(repo, "tobi\n");
  expect(await acceptWorkspace(ws)).toEqual({ ok: false, reason: "konflikt" });
  expect(await readFile(join(repo, "a.txt"), "utf8")).toBe("tobi\n");
  expect(await git(repo, "status", "--porcelain")).toBe("");
  expect(await readFile(join(ws.path, "a.txt"), "utf8")).toBe("agent\n");
});
test("offene Änderungen und anderer Branch verhindern die Abnahme", async () => {
  const { repo, root } = await setup();
  const ws = await createWorkspace({ repo, root, agent: "jette", job: "j1" });
  await commit(ws.path, "zwei\n");
  await writeFile(join(repo, "a.txt"), "in Arbeit\n");
  expect(await acceptWorkspace(ws)).toEqual({ ok: false, reason: "offene_aenderungen" });
  await git(repo, "checkout", "--", "a.txt"); await git(repo, "checkout", "-b", "anders");
  expect(await acceptWorkspace(ws)).toEqual({ ok: false, reason: "anderer_branch" });
});
test("zwei Agenten im selben Projekt, einer wird verworfen", async () => {
  const { repo, root } = await setup();
  const a = await createWorkspace({ repo, root, agent: "jette", job: "j1" });
  const b = await createWorkspace({ repo, root, agent: "hein", job: "j2" });
  await writeFile(join(a.path, "a.txt"), "Müll\n");
  await discardWorkspace(a);
  expect(await git(repo, "branch", "--list", "firma/*")).toContain(b.branch);
  expect(await git(repo, "branch", "--list", "firma/*")).not.toContain(a.branch);
});
test("Kennung kann den Ordner nicht verlassen", async () => {
  const { repo, root } = await setup();
  await expect(createWorkspace({ repo, root, agent: "../x", job: "j1" })).rejects.toThrow("Ungültige Kennung");
});
