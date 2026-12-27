import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { HookEngine, destructiveActionGuard, hookShell } from "@/runtime/hooks";
import { createToolRegistry, bashTool, readTool } from "@/runtime/tools";
import { ctx, tempDir } from "./helpers";

const cmd = (command: string) => ({ type: "command" as const, command });

describe("Hook-Protokoll (Claude Code)", () => {
  test("Exit-Code 2 blockiert, stderr geht als Grund zurück", async () => {
    const hooks = new HookEngine({ PreToolUse: [{ matcher: "Bash", hooks: [cmd("echo 'nicht heute' >&2; exit 2")] }] });
    const reg = createToolRegistry([bashTool], { hooks });
    const r = await reg.execute("bash", { command: "echo hi" }, ctx(await tempDir()));
    expect(r.status).toBe("blocked");
    expect(r.content).toContain("nicht heute");
  });

  test("Negativ: Matcher für Bash greift nicht bei read", async () => {
    const dir = await tempDir();
    await Bun.write(`${dir}/a.txt`, "x");
    const hooks = new HookEngine({ PreToolUse: [{ matcher: "Bash", hooks: [cmd("exit 2")] }] });
    const reg = createToolRegistry([readTool], { hooks });
    const r = await reg.execute("read", { file_path: "a.txt" }, ctx(dir));
    expect(r.status).toBe("completed");
  });

  test("Hook bekommt tool_input als JSON auf stdin", async () => {
    const dir = await tempDir();
    const hooks = new HookEngine({ PreToolUse: [{ matcher: "bash", hooks: [cmd("cat > payload.json")] }] });
    const reg = createToolRegistry([bashTool], { hooks });
    await reg.execute("bash", { command: "echo hi" }, ctx(dir));
    const payload = JSON.parse(await Bun.file(`${dir}/payload.json`).text());
    expect(payload.hook_event_name).toBe("PreToolUse");
    expect(payload.tool_input.command).toBe("echo hi");
  });

  test("JSON permissionDecision deny", async () => {
    const out = JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: "Policy" } });
    const hooks = new HookEngine({ PreToolUse: [{ hooks: [cmd(`echo '${out}'`)] }] });
    const reg = createToolRegistry([bashTool], { hooks });
    const r = await reg.execute("bash", { command: "echo hi" }, ctx(await tempDir()));
    expect(r.status).toBe("blocked");
  });

  test("PostToolUse-Rückmeldung landet beim Modell", async () => {
    const hooks = new HookEngine({ PostToolUse: [{ matcher: "bash", hooks: [cmd(`echo '{"decision":"block","reason":"Lint fehlgeschlagen"}'`)] }] });
    const reg = createToolRegistry([bashTool], { hooks });
    const r = await reg.execute("bash", { command: "echo hi" }, ctx(await tempDir()));
    expect(r.content).toContain("Lint fehlgeschlagen");
  });

  test("UserPromptSubmit: Klartext wird Kontext", async () => {
    const hooks = new HookEngine({ UserPromptSubmit: [{ hooks: [cmd("echo 'Heute ist Sonntag'")] }] });
    const o = await hooks.run("UserPromptSubmit", { session_id: "s", cwd: await tempDir(), prompt: "hi" });
    expect(o.additionalContext).toContain("Heute ist Sonntag");
  });
});

describe("Hook-Shell", () => {
  test("Programm mit Exit-Code 2 blockiert den Befehl", async () => {
    const dir = await tempDir();
    await Bun.write(`${dir}/nein.js`, "console.error('verboten'); process.exit(2)");
    const hooks = new HookEngine({ PreToolUse: [{ matcher: "Bash", hooks: [cmd("node nein.js")] }] });
    const r = await createToolRegistry([bashTool], { hooks }).execute("bash", { command: "echo hi" }, ctx(dir));
    expect(r.status).toBe("blocked");
    expect(r.content).toContain("verboten");
  });

  test("Plugin-Ordner bleibt auch ohne Anführungszeichen ein gültiger Pfad", async () => {
    const dir = await tempDir();
    await Bun.write(`${dir}/nein.js`, "console.error('aus dem Plugin'); process.exit(2)");
    const hooks = new HookEngine({ Stop: [{ pluginRoot: dir, hooks: [cmd("node ${CLAUDE_PLUGIN_ROOT}/nein.js")] }] });
    expect((await hooks.run("Stop", { session_id: "s", cwd: dir })).reason).toBe("aus dem Plugin");
  });

  test("gescheiterter Hook wird gemeldet, dieselbe Meldung nur einmal", async () => {
    const hooks = new HookEngine({ PreToolUse: [{ hooks: [cmd("echo kaputt >&2; exit 1")] }] });
    const seen: string[] = [];
    hooks.onError = (text) => seen.push(text);
    const payload = { session_id: "s", cwd: await tempDir() };
    expect((await hooks.run("PreToolUse", payload, "bash")).block).toBe(false);
    await hooks.run("PreToolUse", payload, "bash");
    expect(seen).toHaveLength(1);
    expect(seen[0]).toContain("PreToolUse");
    expect(seen[0]).toContain("kaputt");
  });

  test("nach dem Zeitlimit geht es sofort weiter, und es wird gemeldet", async () => {
    const hooks = new HookEngine({ Stop: [{ hooks: [{ ...cmd("sleep 20; echo fertig"), timeout: 1 }] }] });
    const start = Date.now();
    const o = await hooks.run("Stop", { session_id: "s", cwd: await tempDir() });
    expect(Date.now() - start).toBeLessThan(8000);
    expect(o.errors.join()).toContain("Zeitlimit");
  }, 25_000);

  test.if(process.platform === "win32")("ohne Git Bash behält PowerShell den Exit-Code", () => {
    const code = (command: string) => {
      const { file, args } = hookShell(command, undefined);
      expect(file).toBe("powershell");
      return spawnSync(file, args).status;
    };
    expect(code("cmd /c exit 2")).toBe(2);
    expect(code("Write-Output ok")).toBe(0);
    expect(code("Get-Item gibt-es-nicht")).toBe(1);
  }, 20_000);
});

describe("Guard im Registry-Ablauf", () => {
  test("auch im bypass-Modus fragt der Guard nach – ohne Nutzer wird blockiert", async () => {
    const hooks = new HookEngine();
    hooks.register("PreToolUse", destructiveActionGuard);
    const reg = createToolRegistry([bashTool], { hooks });
    const r = await reg.execute("bash", { command: "rm -rf /" }, ctx(await tempDir(), "bypassPermissions"));
    expect(r.status).toBe("blocked");
    expect(r.content).toContain("Guard");
  });

  test("mit Bestätigung läuft es, Ablehnung blockiert", async () => {
    const hooks = new HookEngine();
    hooks.register("PreToolUse", destructiveActionGuard);
    const reg = createToolRegistry([bashTool], { hooks });
    const c = ctx(await tempDir(), "bypassPermissions");
    let asked = 0;
    c.services.askPermission = async () => { asked += 1; return false; };
    const r = await reg.execute("bash", { command: "git reset --hard" }, c);
    expect(asked).toBe(1);
    expect(r.status).toBe("blocked");
  });

  test("Negativ: harmloser Befehl im bypass-Modus läuft ohne Nachfrage", async () => {
    const hooks = new HookEngine();
    hooks.register("PreToolUse", destructiveActionGuard);
    const reg = createToolRegistry([bashTool], { hooks });
    const c = ctx(await tempDir(), "bypassPermissions");
    c.services.askPermission = async () => { throw new Error("darf nicht fragen"); };
    const r = await reg.execute("bash", { command: "echo ok" }, c);
    expect(r.status).toBe("completed");
  });

  test("default-Modus: bash fragt, read nicht", async () => {
    const dir = await tempDir();
    await Bun.write(`${dir}/a.txt`, "x");
    const reg = createToolRegistry([bashTool, readTool]);
    const c = ctx(dir, "default");
    expect((await reg.execute("bash", { command: "echo hi" }, c)).status).toBe("blocked");
    expect((await reg.execute("read", { file_path: "a.txt" }, c)).status).toBe("completed");
  });
});
