import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { acceptWorkspace, createWorkspace, discardWorkspace, resetWorkspace, saveWorkspace, setAside, startFrom } from "@/core/firma/workspace";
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
async function ready() {
  const { repo, root } = await setup();
  const ws = await createWorkspace({ repo, root, agent: "jette", job: "j1" });
  return { repo, ws };
}
test("nicht committete Arbeit im Workspace verhindert die Abnahme", async () => {
  const { repo, ws } = await ready();
  await git(repo, "config", "status.showUntrackedFiles", "no");
  await writeFile(join(ws.path, "neu.txt"), "offen\n");
  expect(await acceptWorkspace(ws)).toEqual({ ok: false, reason: "offene_aenderungen" });
  expect(existsSync(join(ws.path, "neu.txt"))).toBe(true);
});
test("ignorierte Datei im Projekt wird nicht überschrieben", async () => {
  for (const name of [".env", ".env/innen.txt"]) {
    const { repo, ws } = await ready();
    await writeFile(join(repo, ".git", "info", "exclude"), ".env\n");
    await writeFile(join(repo, ".env"), "von Tobi\n");
    if (name.includes("/")) await mkdir(join(ws.path, ".env"));
    await writeFile(join(ws.path, name), "vom Agenten\n"); await git(ws.path, "add", "-f", name); await git(ws.path, "commit", "-m", "env");
    expect(await acceptWorkspace(ws)).toEqual({ ok: false, reason: "datei_im_weg" });
    expect(await readFile(join(repo, ".env"), "utf8")).toBe("von Tobi\n");
  }
});
test("Workspace nicht auf seinem Branch: nichts geht verloren", async () => {
  const { ws } = await ready();
  await git(ws.path, "checkout", "--detach"); await commit(ws.path, "zwei\n");
  expect(await acceptWorkspace(ws)).toEqual({ ok: false, reason: "anderer_branch" });
  expect(await readFile(join(ws.path, "a.txt"), "utf8")).toBe("zwei\n");
});
test("Hook lehnt den Merge ab: Projekt bleibt sauber", async () => {
  const { repo, ws } = await ready();
  await commit(ws.path, "zwei\n");
  await writeFile(join(repo, ".git", "hooks", "commit-msg"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  await expect(acceptWorkspace(ws)).rejects.toThrow("git merge");
  expect(await git(repo, "status", "--porcelain")).toBe("");
  expect(await readFile(join(repo, "a.txt"), "utf8")).toBe("eins\n");
  expect(existsSync(join(repo, ".git", "MERGE_HEAD"))).toBe(false);
});
test.if(process.platform === "win32")("gesperrter Ordner: gemergt ist gemergt, Aufräumen lässt sich wiederholen", async () => {
  const { repo, ws } = await ready();
  await commit(ws.path, "zwei\n");
  const blocker = Bun.spawn([process.execPath, "-e", "console.log('da'); setTimeout(() => {}, 60000)"], { cwd: ws.path, stdout: "pipe" });
  await blocker.stdout.getReader().read();
  try {
    expect(await acceptWorkspace(ws)).toEqual({ ok: true, uebrig: ws.path });
    expect(await readFile(join(repo, "a.txt"), "utf8")).toBe("zwei\n");
  } finally { blocker.kill(); await blocker.exited; }
  await discardWorkspace(ws);
  expect(existsSync(ws.path)).toBe(false);
  expect(await git(repo, "branch", "--list", "firma/*")).toBe("");
}, 30_000);
test("Aufräumen folgt keiner Verknüpfung nach draußen", async () => {
  const { ws } = await ready();
  const outside = await tempDir(); await writeFile(join(outside, "wichtig.txt"), "bleibt");
  await symlink(outside, join(ws.path, "node_modules"), "junction");
  // Git kennt den Workspace nicht mehr: der eigene Löschweg greift
  await rm(join(ws.path, ".git"));
  await discardWorkspace(ws);
  expect(existsSync(ws.path)).toBe(false);
  expect(await readFile(join(outside, "wichtig.txt"), "utf8")).toBe("bleibt");
});
test("ignorierte Datei in einem Ordner, den der Agent durch eine Datei ersetzt", async () => {
  const { repo, root } = await setup();
  await mkdir(join(repo, "d")); await writeFile(join(repo, "d", "x"), "x"); await git(repo, "add", "d/x"); await git(repo, "commit", "-m", "d");
  await writeFile(join(repo, ".git", "info", "exclude"), "geheim.env\n"); await writeFile(join(repo, "d", "geheim.env"), "von Tobi");
  const ws = await createWorkspace({ repo, root, agent: "jette", job: "j1" });
  await rm(join(ws.path, "d"), { recursive: true }); await writeFile(join(ws.path, "d"), "jetzt Datei"); await git(ws.path, "add", "-A"); await git(ws.path, "commit", "-m", "d ist Datei");
  expect(await acceptWorkspace(ws)).toEqual({ ok: false, reason: "datei_im_weg" });
  expect(await readFile(join(repo, "d", "geheim.env"), "utf8")).toBe("von Tobi");
});
test("neue Datei in einem ignorierten Ordner stört nur, wenn es sie dort schon gibt", async () => {
  for (const mine of ["andere.txt", "neu.txt"]) {
    const { repo, ws } = await ready();
    await writeFile(join(repo, ".git", "info", "exclude"), "out/\n");
    await mkdir(join(repo, "out")); await writeFile(join(repo, "out", mine), "von Tobi");
    await mkdir(join(ws.path, "out")); await writeFile(join(ws.path, "out", "neu.txt"), "Agent"); await git(ws.path, "add", "-f", "out/neu.txt"); await git(ws.path, "commit", "-m", "neu");
    expect(await acceptWorkspace(ws)).toEqual(mine === "neu.txt" ? { ok: false, reason: "datei_im_weg" } : { ok: true });
    expect(await readFile(join(repo, "out", mine), "utf8")).toBe("von Tobi");
  }
});
test("offener Merge des Nutzers wird nicht abgebrochen", async () => {
  const { repo, ws } = await ready();
  await commit(ws.path, "zwei\n");
  await git(repo, "checkout", "-b", "andere"); await commit(repo, "drei\n"); await git(repo, "checkout", "main");
  await git(repo, "merge", "-s", "ours", "--no-commit", "--no-ff", "andere");
  expect(existsSync(join(repo, ".git", "MERGE_HEAD"))).toBe(true);
  expect(await acceptWorkspace(ws)).toEqual({ ok: false, reason: "offene_aenderungen" });
  expect(existsSync(join(repo, ".git", "MERGE_HEAD"))).toBe(true);
});
test("nur Groß- und Kleinschreibung geändert ist kein Hindernis", async () => {
  const { repo, ws } = await ready();
  await git(ws.path, "mv", "a.txt", "A.txt"); await git(ws.path, "commit", "-m", "umbenannt");
  expect(await acceptWorkspace(ws)).toEqual({ ok: true });
  expect(await git(repo, "ls-files")).toBe("A.txt");
});
test("der Zwischenstand startet keinen Hook, auch keinen, den --no-verify durchlässt", async () => {
  const { repo, ws } = await ready();
  await writeFile(join(repo, ".git", "hooks", "post-commit"), "#!/bin/sh\necho x > hook-lief.txt\n", { mode: 0o755 });
  await writeFile(join(ws.path, "rest.txt"), "halb");
  await saveWorkspace(ws, "Zwischenstand");
  expect(await git(ws.path, "log", "-1", "--format=%s")).toBe("Zwischenstand");
  expect(existsSync(join(ws.path, "hook-lief.txt"))).toBe(false);
});

test("im Ordner des Agenten löst der Hauptprozess keine Hooks aus", async () => {
  const { repo, root } = await setup();
  await git(repo, "config", "core.hooksPath", ".husky");
  const ws = await createWorkspace({ repo, root, agent: "p", job: "j" });
  const mark = join(root, "hook-lief").replaceAll("\\", "/");
  await mkdir(join(ws.path, ".husky"), { recursive: true });
  await writeFile(join(ws.path, ".husky", "post-index-change"), `#!/bin/sh\necho x >> "${mark}"\n`, { mode: 0o755 });
  const change = () => writeFile(join(ws.path, "a.txt"), `${Math.random()}\n`);
  for (const step of [() => saveWorkspace(ws, "x"), () => resetWorkspace(ws), () => setAside(ws, join(root, "weg.diff")), () => startFrom(ws, "main")]) {
    await mkdir(join(ws.path, ".husky"), { recursive: true });
    await writeFile(join(ws.path, ".husky", "post-index-change"), `#!/bin/sh\necho x >> "${mark}"\n`, { mode: 0o755 });
    await change();
    await step();
    expect(existsSync(mark)).toBe(false);
  }
});
