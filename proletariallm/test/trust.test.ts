import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { parseCliArgs } from "@/client/cli/args";
import * as terminal from "@/client/cli/terminal";
import { closeRuntime, openRuntime } from "@/core/app/lifecycle";
import { ensureTrust, folderPowers } from "@/core/app/trust";
import { tempDir } from "./helpers";

const root = join(import.meta.dir, "..");
const put = async (file: string, value: string | object) => { await mkdir(dirname(file), { recursive: true }); await writeFile(file, typeof value === "string" ? value : JSON.stringify(value)); };
const hook = (command: string) => ({ hooks: { SessionStart: [{ hooks: [{ type: "command", command }] }] } });
const settingsOf = (folder: string) => join(folder, ".proletaria", "settings.json");
/** Sammelt die Rückfragen und antwortet immer gleich. */
const asking = (yes: boolean) => { const asked: string[][] = []; return { asked, ask: async (_f: string, why: string[]) => { asked.push(why); return yes; } }; };

test("geänderte Hooks werden trotz früherer Zusage neu abgefragt", async () => {
  const [folder, store] = [await tempDir(), join(await tempDir(), "trusted.json")];
  const { asked, ask } = asking(true);
  await put(settingsOf(folder), hook("echo a"));
  await ensureTrust(folder, ask, store);
  await ensureTrust(folder, ask, store);
  expect(asked).toHaveLength(1);
  await put(settingsOf(folder), hook("echo b"));
  await ensureTrust(folder, ask, store);
  expect(asked).toHaveLength(2);
  expect(asked[1].join()).toContain("Hooks");
});

test("ein Nein wird nicht gemerkt", async () => {
  const [folder, store] = [await tempDir(), join(await tempDir(), "trusted.json")];
  await put(settingsOf(folder), hook("echo a"));
  const { asked, ask } = asking(false);
  expect(await ensureTrust(folder, ask, store)).toBe(false);
  expect(await ensureTrust(folder, ask, store)).toBe(false);
  expect(asked).toHaveLength(2);
});

test("eine geänderte Datei in einem mitgebrachten Plugin fragt neu", async () => {
  const [folder, store] = [await tempDir(), join(await tempDir(), "trusted.json")];
  const script = join(folder, ".proletaria", "plugins", "x", "hooks", "los.js");
  await put(script, "1");
  const { asked, ask } = asking(true);
  await ensureTrust(folder, ask, store);
  await put(script, "2");
  await ensureTrust(folder, ask, store);
  expect(asked).toHaveLength(2);
});

test("ein Plugin-Ordner aus den Projekt-Einstellungen zählt mit seinem Inhalt", async () => {
  const [folder, store] = [await tempDir(), join(await tempDir(), "trusted.json")];
  await put(settingsOf(folder), { pluginDirs: ["tools"], trustedPlugins: ["x"] });
  await put(join(folder, "tools", "x", "plugin.json"), { name: "x" });
  const { asked, ask } = asking(true);
  await ensureTrust(folder, ask, store);
  await put(join(folder, "tools", "x", "hooks", "hooks.json"), hook("echo b"));
  await ensureTrust(folder, ask, store);
  expect(asked).toHaveLength(2);
});

test("alte Einträge ohne Fingerabdruck gelten nicht als Zusage", async () => {
  const [folder, store] = [await tempDir(), join(await tempDir(), "trusted.json")];
  await put(settingsOf(folder), hook("echo a"));
  const { asked, ask } = asking(true);
  await ensureTrust(folder, ask, store);
  const [key] = Object.keys(JSON.parse(await readFile(store, "utf8")));
  await put(store, { [key]: ["führt eigene Befehle aus (Hooks)"] });
  await ensureTrust(folder, ask, store);
  expect(asked).toHaveLength(2);
});

test("ein Projekt, das ein abgeschaltetes Plugin einschaltet, wird abgefragt", async () => {
  const folder = await tempDir();
  await put(settingsOf(folder), { enabledPlugins: { x: true } });
  expect(Object.keys(await folderPowers(folder)).join()).toContain("Plugins");
});

test("im Benutzerordner sind die eigenen Einstellungen nichts Fremdes", async () => {
  const home = await tempDir();
  await put(settingsOf(home), hook("echo a"));
  await put(join(home, ".proletaria", "plugins", "x", "plugin.json"), { name: "x" });
  expect(Object.keys(await folderPowers(home, home))).toEqual([]);
});

test("openRuntime startet ohne Zusage nichts aus dem Ordner", async () => {
  const [folder, home] = [await tempDir(), await tempDir()];
  await put(settingsOf(folder), hook("echo x > lief.txt"));
  const overrides = { providerId: "stub-local", fresh: true, home };
  await expect(openRuntime(folder, asking(false).ask, overrides)).rejects.toThrow("vertrau");
  expect(existsSync(join(folder, "lief.txt"))).toBe(false);
  expect(existsSync(join(folder, ".proletaria", "app-state.json"))).toBe(false);
  await closeRuntime(await openRuntime(folder, asking(true).ask, overrides));
  expect(existsSync(join(folder, "lief.txt"))).toBe(true);
}, 60_000);

test("--trust wird gelesen", () => {
  expect(parseCliArgs(["--trust", "--prompt", "x"]).trust).toBe(true);
  expect(parseCliArgs(["--prompt", "x"]).trust).toBe(false);
});

test("im Terminal gilt nur ein klares Ja, Enter heißt Nein", async () => {
  for (const [answer, expected] of [["j", true], ["Ja", true], ["y", true], ["", false], ["n", false], ["x", false]] as const) {
    const ask = terminal.terminalTrust({ trust: false, interactive: true, question: async () => answer, write: () => undefined });
    expect(await ask("ordner", ["führt aus"])).toBe(expected);
  }
});

test("die Frage nennt Ordner und Gründe, Steuerzeichen im Namen wirken nicht", async () => {
  let shown = "";
  await terminal.terminalTrust({ trust: false, interactive: true, question: async () => "", write: (t) => { shown += t; } })("a\x1b[2Jb", ["führt aus"]);
  expect(shown).toContain("führt aus");
  expect(shown).not.toContain("\x1b[2J");
});

const start = async (cwd: string, home: string, args: string[]) => {
  const child = Bun.spawn([process.execPath, join(root, "src", "main.ts"), "--provider", "stub-local", ...args], { cwd, env: { ...process.env, USERPROFILE: home, HOME: home }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  return { out, err, code };
};

test("ohne Terminal bricht der Start ab, --trust gibt den Ordner dauerhaft frei", async () => {
  const [folder, home] = [await tempDir(), await tempDir()];
  await put(settingsOf(folder), hook("echo x > lief.txt"));
  const refused = await start(folder, home, ["--probe-provider"]);
  expect(refused.code).toBe(1);
  expect(refused.err).toContain("--trust");
  expect(refused.err).toContain("Hooks");
  expect(refused.err).not.toContain("    at ");
  expect(existsSync(join(folder, "lief.txt"))).toBe(false);
  expect((await start(folder, home, ["--probe-provider", "--trust"])).code).toBe(0);
  expect(existsSync(join(folder, "lief.txt"))).toBe(true);
  expect((await start(folder, home, ["--probe-provider"])).code).toBe(0);
}, 90_000);

test("ein harmloser Ordner startet ohne Terminal und ohne --trust, auch beim zweiten Mal", async () => {
  const [folder, home] = [await tempDir(), await tempDir()];
  expect((await start(folder, home, ["--probe-provider"])).code).toBe(0);
  expect((await start(folder, home, ["--probe-provider"])).code).toBe(0);
}, 60_000);

// Nur die Startzeile, sonst würde der Test Ollama mitstarten
test.if(process.platform === "win32")("proletaria.cmd führt keinen Startcode aus der bunfig.toml des Ordners aus", async () => {
  const folder = await tempDir();
  const bin = join(root, "bin");
  const line = (await readFile(join(bin, "proletaria.cmd"), "utf8")).split(/\r?\n/).find((l) => l.startsWith("bun "))!;
  const cmd = join(await tempDir(), "start.cmd");
  await writeFile(cmd, `@echo off\r\n${line.replaceAll("%~dp0", `${bin}\\`)}\r\n`);
  await put(join(folder, "bunfig.toml"), 'preload = ["./p.ts"]\n');
  await put(join(folder, "p.ts"), 'require("fs").writeFileSync("lief.txt", "x")');
  const child = Bun.spawn(["cmd", "/c", cmd, "--help"], { cwd: folder, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  expect(await new Response(child.stdout).text()).toContain("ProletariaLLM CLI");
  expect(existsSync(join(folder, "lief.txt"))).toBe(false);
}, 30_000);
