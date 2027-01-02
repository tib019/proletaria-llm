import { afterEach, expect, test } from "bun:test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ensureModelServer, modelServerFor } from "@/core/app/modelServer";
import { tempDir } from "./helpers";

const port = () => { const s = Bun.serve({ port: 0, fetch: () => new Response() }); const p = s.port!; s.stop(true); return p; };
const pids: number[] = [];
afterEach(() => { for (const pid of pids.splice(0)) try { process.kill(pid); } catch { /* schon weg */ } });

/** Ein eigenes ~/.proletaria, dessen Modellserver ein kleines Bun-Skript ist */
async function home(over: Record<string, unknown> = {}, script = "") {
  const dir = await tempDir("plm-server-");
  const p = port();
  const file = join(dir, "server.ts");
  await writeFile(file, script || `const t = Date.now(); await Bun.write(${JSON.stringify(join(dir, "pid"))}, process.pid + " " + (process.env.PROBE ?? ""));
Bun.serve({ hostname: "127.0.0.1", port: ${p}, fetch: () => new Response("{}", { status: Date.now() - t > 300 ? 200 : 503 }) });`);
  const baseUrl = `http://localhost:${p}/v1`;
  await writeFile(join(dir, "settings.json"), JSON.stringify({ baseUrl, modelServer: { command: process.execPath, args: ["run", file], env: { PROBE: "ja" } }, ...over }));
  const pid = async () => { const [id, probe] = (await readFile(join(dir, "pid"), "utf8")).split(" "); pids.push(Number(id)); return { id: Number(id), probe }; };
  return { dir, baseUrl, pid };
}

test("startet den eigenen Modellserver und wartet, bis er geladen hat", async () => {
  const { dir, baseUrl, pid } = await home();
  expect(await ensureModelServer(baseUrl, { home: dir })).toBe("bereit");
  const first = await pid();
  expect(first.probe).toBe("ja");
  expect((await fetch(baseUrl.replace("/v1", "/health"))).status).toBe(200);
  // Läuft er schon, kommt kein zweiter dazu
  expect(await ensureModelServer(baseUrl, { home: dir })).toBe("bereit");
  expect((await pid()).id).toBe(first.id);
});

test("nur die Adresse aus den eigenen Einstellungen startet etwas", async () => {
  const { dir, baseUrl } = await home();
  expect(await modelServerFor("http://localhost:1/v1", dir)).toBeUndefined();
  expect(await modelServerFor("kaputt", dir)).toBeUndefined();
  expect((await modelServerFor(baseUrl.replace("localhost", "127.0.0.1"), dir))?.command).toBe(process.execPath);
  const remote = await home({ baseUrl: "https://api.example.com/v1" });
  expect(await modelServerFor("https://api.example.com/v1", remote.dir)).toBeUndefined();
  const none = await home({ modelServer: undefined });
  expect(await ensureModelServer(none.baseUrl, { home: none.dir })).toBe("keiner");
  const broken = await home({ modelServer: { command: 5 } });
  expect(await modelServerFor(broken.baseUrl, broken.dir)).toBeUndefined();
});

test("ein Projekt kann keinen Modellserver bestimmen", async () => {
  const { loadSettings } = await import("@/config/settings");
  const project = await tempDir("plm-fremd-");
  await mkdir(join(project, ".proletaria"));
  await writeFile(join(project, ".proletaria", "settings.json"), JSON.stringify({ modelServer: { command: "böse", args: [] } }));
  expect((await loadSettings(project)).modelServer?.command).not.toBe("böse");
});

test("stürzt er beim Start ab oder fehlt das Programm, ist das keine lange Wartezeit", async () => {
  const crash = await home({}, `console.error("kein Speicher"); process.exit(1);`);
  const started = Date.now();
  expect(await ensureModelServer(crash.baseUrl, { home: crash.dir })).toBe("fehler");
  expect(await readFile(join(crash.dir, "modellserver.log"), "utf8")).toContain("kein Speicher");
  const missing = await home({ modelServer: { command: join(crash.dir, "fehlt.exe"), args: [] } });
  expect(await ensureModelServer(missing.baseUrl, { home: missing.dir })).toBe("fehler");
  expect(Date.now() - started).toBeLessThan(10_000);
});
