import { describe, expect, test } from "bun:test";
import { mkdir, readdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import JSZip from "jszip";
import type { UploadedFile } from "@/client/web/server";
import { createAppRuntime, shutdownRuntime } from "@/core/app/runtime";
import { createExtensionStore } from "@/runtime/extensions/install";
import { tempDir } from "./helpers";

const file = (path: string, text = "x"): UploadedFile => ({ path, bytes: Buffer.from(text) });
const skillText = (name: string) => `---\nname: ${name}\ndescription: ${name} hilft\n---\nAnleitung`;
const exists = (path: string) => stat(path).then(() => true, () => false);

async function zip(entries: Record<string, string>, unix: Record<string, number> = {}, name = "u.zip"): Promise<UploadedFile[]> {
  const archive = new JSZip();
  for (const [path, text] of Object.entries(entries)) archive.file(path, text, { createFolders: false, unixPermissions: unix[path] ?? 0o100644 });
  return [{ path: name, bytes: await archive.generateAsync({ type: "uint8array", compression: "DEFLATE", platform: "UNIX" }) }];
}

/** Plugin mit je einem Hook und MCP-Server, die beim Start eine Spur hinterlassen */
function plugin(name: string, marker: string, extra: Record<string, unknown> = {}): UploadedFile[] {
  const touch = `echo lief >> "${marker.replaceAll("\\", "/")}"`;
  return [
    file(`${name}/.claude-plugin/plugin.json`, JSON.stringify({ name, description: "Probe", ...extra })),
    file(`${name}/skills/s1/SKILL.md`, skillText("s1")),
    file(`${name}/commands/gruss.md`, "Sag hallo"),
    file(`${name}/agents/pruefer.md`, "---\nname: pruefer\n---\nPrüfe"),
    file(`${name}/hooks/hooks.json`, JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: "command", command: touch }] }] } })),
    file(`${name}/.mcp.json`, JSON.stringify({ mcpServers: { probe: { command: "node", args: ["${CLAUDE_PLUGIN_ROOT}/server.js"], env: { A: "b c" } } } }))
  ];
}
const install = async (home: string, files: UploadedFile[], programs = false) => {
  const store = createExtensionStore(home);
  return store.install((await store.inspect(files)).token, programs);
};

describe("Pfade", () => {
  const bad = ["../x", "..\\x", "a/../../x", "C:\\x", "C:x", "/etc/x", "\\\\server\\x", "a//b", "CON.md", "a/nul", "com1.txt", "lpt9", "x.", "x ", "a:strom", "a\0b", "./x"];
  test("Ausbrüche, Laufwerke, Gerätenamen und Punkt am Ende werden abgelehnt, als Ordner wie als ZIP", async () => {
    const home = await tempDir();
    const store = createExtensionStore(home);
    for (const path of bad) await expect(store.inspect([file("s/SKILL.md", skillText("s")), file(path)])).rejects.toThrow("Unzulässiger Pfad");
    for (const path of ["../x", "..\\x", "a/../../x", "C:\\x", "/abs", "CON.md"]) await expect(store.inspect(await zip({ "s/SKILL.md": skillText("s"), [path]: "x" }))).rejects.toThrow("Unzulässiger Pfad");
    expect(await readdir(join(home, "uploads")).catch(() => [])).toEqual([]);
  });
  test("doppelte Pfade, Datei als Ordner, Symlink im ZIP, ZIP-Bombe, zu viele Dateien", async () => {
    const store = createExtensionStore(await tempDir());
    const skill = file("s/SKILL.md", skillText("s"));
    await expect(store.inspect([skill, file("s/a"), file("s/A")])).rejects.toThrow("Doppelter Pfad");
    await expect(store.inspect([skill, file("s/a"), file("s/a/b")])).rejects.toThrow("lässt sich nicht anlegen");
    await expect(store.inspect(await zip({ "s/SKILL.md": skillText("s"), "s/link": "/etc/passwd" }, { "s/link": 0o120777 }))).rejects.toThrow("Verknüpfungen");
    const bomb = await zip({ "s/SKILL.md": skillText("s"), "s/gross": "0".repeat(51 * 1024 * 1024) });
    expect(bomb[0].bytes.length).toBeLessThan(1024 * 1024);
    await expect(store.inspect(bomb)).rejects.toThrow("größer als 50 MB");
    // Lügt das Archiv über die Größe, zählt trotzdem das Entpackte
    const lying = Buffer.from(bomb[0].bytes);
    // Nur die große Datei, sie steht zuletzt im Inhaltsverzeichnis
    lying.writeUInt32LE(10, lying.lastIndexOf("PK\x01\x02") + 24);
    await expect(store.inspect([{ path: "u.zip", bytes: lying }])).rejects.toThrow("größer als 50 MB");
    await expect(store.inspect([skill, ...Array.from({ length: 2000 }, (_, i) => file(`s/${i}`))])).rejects.toThrow("mehr als 2000");
    await expect(store.inspect([{ path: "u.zip", bytes: Buffer.from("kein Archiv") }])).rejects.toThrow("lässt sich nicht lesen");
  }, 60_000);
  test("Beiwerk fällt weg", async () => {
    const home = await tempDir();
    await install(home, [file("s/SKILL.md", skillText("s")), file("s/.git/config"), file("s/__MACOSX/a"), file("s/.DS_Store")]);
    expect(await readdir(join(home, "skills", "s"))).toEqual(["SKILL.md"]);
  });
});

describe("Erkennen", () => {
  test("zwei Plugins, nichts Brauchbares, schlechte Namen", async () => {
    const store = createExtensionStore(await tempDir());
    await expect(store.inspect([file("x/a/.claude-plugin/plugin.json", "{}"), file("x/b/.claude-plugin/plugin.json", "{}")])).rejects.toThrow("mehrere Plugins");
    await expect(store.inspect([file("plugin.json", "{}"), file("b/.CLAUDE-PLUGIN/Plugin.json", "{}")])).rejects.toThrow("mehrere Plugins");
    await expect(store.inspect([file("readme.md")])).rejects.toThrow("weder ein Plugin noch ein Skill");
    for (const name of ["..", "a/b", "con", "a.", ".a", "x".repeat(65), ""]) {
      await expect(store.inspect([file("p/plugin.json", JSON.stringify({ name }))])).rejects.toThrow("Unzulässiger Name");
      if (name) await expect(store.inspect([file("SKILL.md", skillText(name))])).rejects.toThrow("Unzulässiger Name");
    }
    await expect(store.inspect([file("SKILL.md", "ohne Kopf")])).rejects.toThrow("name:");
  });
  test("Manifest-Pfade dürfen nicht hinausführen", async () => {
    const store = createExtensionStore(await tempDir());
    for (const key of ["hooks", "mcpServers"]) {
      for (const value of ["../h.json", "./../h.json", "..\\h.json", "C:\\h.json", "/h.json"]) {
        await expect(store.inspect([file("p/plugin.json", JSON.stringify({ name: "p", [key]: value }))])).rejects.toThrow("hinaus");
      }
      await expect(store.inspect([file("p/plugin.json", JSON.stringify({ name: "p", [key]: ["../h.json"] }))])).rejects.toThrow("unbekannte Form");
    }
    await expect(store.inspect([file("p/plugin.json", "kaputt")])).rejects.toThrow("nicht lesbar");
    await expect(store.inspect([file("p/plugin.json", "{}"), file("p/commands/a.md/x")])).rejects.toThrow("nicht lesbar");
    await expect(store.inspect([file("p/plugin.json", "{}"), file("p/hooks/hooks.json", `{"hooks":{"Stop":"x"}}`)])).rejects.toThrow("fehlerhaft");
  });
  test("Vorschau nennt Inhalt und jedes Programm mit ganzem Befehl; SKILL.md allein und als ZIP", async () => {
    const home = await tempDir();
    const store = createExtensionStore(home);
    const preview = await store.inspect(plugin("probe", join(home, "spur")));
    expect(preview).toMatchObject({ kind: "plugin", names: ["probe"], description: "Probe", skills: ["s1"], commands: ["gruss"], agents: ["pruefer"], replaces: false });
    expect(preview.programs.map((p) => p.what)).toEqual(["Hook SessionStart", "MCP probe"]);
    expect(preview.programs[0].command).toContain("echo lief >> ");
    expect(preview.programs[1].command).toBe(`A="b c" node \${CLAUDE_PLUGIN_ROOT}/server.js`);
    expect(await exists(join(home, "plugins"))).toBe(false);
    expect((await store.inspect([file("SKILL.md", skillText("solo"))])).names).toEqual(["solo"]);
    expect((await store.inspect(await zip({ "eins/SKILL.md": skillText("eins"), "zwei/SKILL.md": "---\ndescription: d\n---\n" }))).names).toEqual(["eins", "zwei"]);
  });
});

describe("Installieren und Entfernen", () => {
  test("installiert, verzeichnet, ersetzt nur Eigenes und entfernt nur Verzeichnetes", async () => {
    const home = await tempDir();
    const store = createExtensionStore(home);
    expect(await install(home, [file("s/SKILL.md", skillText("s")), file("s/alt.txt")])).toBe("„s“ ist installiert.");
    expect(await store.list()).toEqual([{ kind: "skill", name: "s", programs: false }]);
    const next = await store.inspect([file("s/SKILL.md", skillText("s")), file("s/neu.txt")]);
    expect(next.replaces).toBe(true);
    await store.install(next.token, false);
    expect((await readdir(join(home, "skills", "s"))).sort()).toEqual(["SKILL.md", "neu.txt"]);
    expect(await readdir(join(home, "uploads"))).toEqual([]);

    await mkdir(join(home, "skills", "fremd"), { recursive: true });
    await writeFile(join(home, "skills", "fremd", "meins"), "bleibt");
    await expect(install(home, [file("fremd/SKILL.md", skillText("fremd"))])).rejects.toThrow("gibt es schon");
    // Bei mehreren Skills gilt: alle oder keiner
    await expect(install(home, [file("a/SKILL.md", skillText("a")), file("fremd/SKILL.md", skillText("fremd"))])).rejects.toThrow("gibt es schon");
    expect((await readdir(join(home, "skills"))).sort()).toEqual(["fremd", "s"]);
    await expect(store.remove("skill", "fremd")).rejects.toThrow("nicht hier hochgeladen");
    await expect(store.remove("skill", "../skills/fremd")).rejects.toThrow("nicht hier hochgeladen");
    await expect(store.remove("plugin", "s")).rejects.toThrow("nicht hier hochgeladen");
    expect(await readFile(join(home, "skills", "fremd", "meins"), "utf8")).toBe("bleibt");
    expect(await store.remove("skill", "s")).toBe("„s“ ist entfernt.");
    expect(await readdir(join(home, "skills"))).toEqual(["fremd"]);
    expect(await store.list()).toEqual([]);
  });
  test("eine Verknüpfung am Ziel wird weder ersetzt noch geleert", async () => {
    const [home, outside] = [await tempDir(), await tempDir()];
    await writeFile(join(outside, "wichtig"), "bleibt");
    await install(home, [file("s/SKILL.md", skillText("s"))]);
    await rm(join(home, "skills", "s"), { recursive: true });
    await symlink(outside, join(home, "skills", "s"), "junction");
    await expect(install(home, [file("s/SKILL.md", skillText("s"))])).rejects.toThrow("gibt es schon");
    await expect(createExtensionStore(home).remove("skill", "s")).rejects.toThrow("kein gewöhnlicher Ordner");
    expect(await readFile(join(outside, "wichtig"), "utf8")).toBe("bleibt");
  });
  test("defektes installed.json wird nie überschrieben", async () => {
    const home = await tempDir();
    await install(home, [file("s/SKILL.md", skillText("s"))]);
    const store = createExtensionStore(home);
    for (const broken of ["{kaputt", "{}", `[{"kind":"skill","name":"../x","programs":false}]`]) {
      await writeFile(join(home, "installed.json"), broken);
      await expect(store.list()).rejects.toThrow("nicht lesbar");
      await expect(store.remove("skill", "s")).rejects.toThrow("nicht lesbar");
      await expect(store.inspect([file("t/SKILL.md", skillText("t"))])).rejects.toThrow("nicht lesbar");
      expect(await readFile(join(home, "installed.json"), "utf8")).toBe(broken);
    }
    expect(await exists(join(home, "skills", "s", "SKILL.md"))).toBe(true);
  });
  test("Token: unbekannt, doppelt, abgelaufen, vom nächsten Upload verdrängt", async () => {
    const home = await tempDir();
    let time = Date.now();
    const store = createExtensionStore(home, () => time);
    const upload = [file("s/SKILL.md", skillText("s"))];
    await expect(store.install("../../x", false)).rejects.toThrow("abgelaufen");
    const first = await store.inspect(upload);
    const second = await store.inspect(upload);
    await expect(store.install(first.token, false)).rejects.toThrow("abgelaufen");
    time += 31 * 60_000;
    await expect(store.install(second.token, false)).rejects.toThrow("abgelaufen");
    const third = await store.inspect(upload);
    const twice = await Promise.allSettled([store.install(third.token, false), store.install(third.token, false)]);
    expect(twice.map((r) => r.status)).toEqual(["fulfilled", "rejected"]);
    expect(await readdir(join(home, "uploads"))).toEqual([]);
  });
  test("gleichzeitiges Installieren verliert keinen Eintrag", async () => {
    const home = await tempDir();
    const store = createExtensionStore(home);
    for (let round = 0; round < 3; round += 1) {
      const a = await store.inspect([file("a/SKILL.md", skillText(`a${round}`))]);
      const b = store.inspect([file("b/SKILL.md", skillText(`b${round}`))]);
      const done = store.install(a.token, false).catch(() => "verdrängt");
      await Promise.all([done, b.then((p) => createExtensionStore(home).install(p.token, false))]);
    }
    const names = (await store.list()).map((e) => e.name).sort();
    expect(names).toEqual((await readdir(join(home, "skills"))).sort());
    expect(names.length).toBeGreaterThanOrEqual(3);
  });
});

describe("Start", () => {
  async function run(home: string, cwd: string) {
    const runtime = await createAppRuntime(cwd, { providerId: "stub-local", fresh: true, home });
    await runtime.hooks.run("SessionStart", { session_id: "t", cwd, source: "startup" }, "startup");
    const found = {
      mcp: runtime.mcpClients.map((c) => c.name), plugins: runtime.plugins.map((p) => p.name),
      skills: runtime.skills.map((s) => s.name), hooks: runtime.plugins.flatMap((p) => Object.keys(p.hooks))
    };
    await shutdownRuntime(runtime);
    return found;
  }
  test("ohne Häkchen startet nichts, auch bei defektem Verzeichnis; mit Häkchen alles", async () => {
    const [home, cwd] = [await tempDir(), await tempDir()];
    const marker = join(home, "spur");
    await install(home, plugin("probe", marker), false);
    let found = await run(home, cwd);
    expect(found.plugins).toContain("probe");
    expect(found.skills).toContain("probe:s1");
    expect(found.mcp).not.toContain("probe");
    expect(found.hooks).toEqual([]);
    expect(await exists(marker)).toBe(false);

    await install(home, plugin("probe", marker), true);
    found = await run(home, cwd);
    expect(found.mcp).toContain("probe");
    expect(await exists(marker)).toBe(true);

    await rm(marker);
    await writeFile(join(home, "installed.json"), "kaputt");
    found = await run(home, cwd);
    expect(found.mcp).not.toContain("probe");
    expect(await exists(marker)).toBe(false);
  }, 60_000);
  test("nicht Verzeichnetes läuft wie bisher; der Home-Ordner als Projekt umgeht nichts", async () => {
    const base = await tempDir();
    const home = join(base, ".proletaria");
    const marker = join(base, "spur");
    await install(home, plugin("probe", marker), false);
    for (const item of plugin("eigen", join(base, "eigen-spur"))) {
      const path = join(home, "plugins", item.path);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, item.bytes);
    }
    const found = await run(home, base);
    expect(found.mcp).toEqual(expect.arrayContaining(["probe"]));
    expect(await exists(marker)).toBe(false);
    expect(await exists(join(base, "eigen-spur"))).toBe(true);
  }, 60_000);
});
