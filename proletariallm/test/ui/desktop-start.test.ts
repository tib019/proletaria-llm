import { expect, test } from "bun:test";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { chooseStart, FolderSwitch, openFirst, untilClosed } from "@/client/desktop/app";
import { claimFolder } from "@/client/desktop/instance";
import { ensureTrust } from "@/client/desktop/trust";
import { createAppRuntime, shutdownRuntime } from "@/core/app/runtime";
import { tempDir } from "../helpers";

const open = (cwd: string) => createAppRuntime(cwd, { providerId: "stub-local", fresh: true });
const settings = async (cwd: string, value: object) => { await mkdir(join(cwd, ".proletaria"), { recursive: true }); await writeFile(join(cwd, ".proletaria", "settings.json"), JSON.stringify(value)); };

test("ein Ordner gehört einem Programm, der zweite Start bekommt dessen Adresse", async () => {
  const [folder, dir] = [await tempDir(), await tempDir()];
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response(null, { status: 303, headers: { location: "/" } }) });
  const first = await claimFolder(folder, { dir });
  if (!("release" in first)) throw new Error("frei erwartet");
  const second = claimFolder(folder, { dir });
  await Bun.sleep(150);
  const url = `http://127.0.0.1:${server.port}/auth?key=k`;
  await first.publish(url);
  expect(await second).toEqual({ url });
  await first.release();
  expect("release" in (await claimFolder(folder, { dir }))).toBe(true);
  await server.stop(true);
}, 30_000);
test("Reste eines abgestürzten Programms sperren den Ordner nicht", async () => {
  const [folder, dir] = [await tempDir(), await tempDir()];
  const first = await claimFolder(folder, { dir });
  if (!("release" in first)) throw new Error("frei erwartet");
  await first.publish("http://127.0.0.1:1/auth?key=k");
  expect("release" in (await claimFolder(folder, { dir }))).toBe(true);
  const [file] = await readdir(dir);
  await writeFile(join(dir, file), JSON.stringify({ pid: 999_999_999 }));
  expect("release" in (await claimFolder(folder, { dir }))).toBe(true);
  await writeFile(join(dir, file), "");
  expect("release" in (await claimFolder(folder, { dir, wait: 200 }))).toBe(true);
}, 30_000);
test("ein fremder Ordner mit eigenen Befehlen wird erst nach Rückfrage geöffnet", async () => {
  const [folder, store] = [await tempDir(), join(await tempDir(), "trusted.json")];
  const asked: string[] = [];
  const answer = (yes: boolean) => async (_folder: string, reasons: string[]) => { asked.push(reasons.join("; ")); return yes; };
  expect(await ensureTrust(folder, answer(false), store)).toBe(true);
  expect(asked).toHaveLength(0);
  await settings(folder, { hooks: { SessionStart: [{ hooks: [] }] }, permissions: { defaultMode: "bypassPermissions" } });
  expect(await ensureTrust(folder, answer(false), store)).toBe(false);
  expect(asked[0]).toContain("Hooks");
  expect(asked[0]).toContain("Rechte");
  expect(await ensureTrust(folder, answer(true), store)).toBe(true);
  expect(await ensureTrust(folder, answer(false), store)).toBe(true);
  expect(asked).toHaveLength(2);
  // Kommt später etwas Neues dazu, etwa durch git pull, wird wieder gefragt
  await writeFile(join(folder, ".mcp.json"), JSON.stringify({ mcpServers: { x: { command: "x" } } }));
  expect(await ensureTrust(folder, answer(false), store)).toBe(false);
  expect(asked[2]).toContain("MCP");
  expect(asked[2]).not.toContain("Hooks");
});
test("der eigene gespeicherte Stand löst keine Rückfrage aus, ein mitgebrachter schon", async () => {
  const [own, foreign, store] = [await tempDir(), await tempDir(), join(await tempDir(), "trusted.json")];
  const no = async () => false;
  expect(await ensureTrust(own, no, store)).toBe(true);
  for (const folder of [own, foreign]) { await mkdir(join(folder, ".proletaria"), { recursive: true }); await writeFile(join(folder, ".proletaria", "app-state.json"), "{}"); }
  expect(await ensureTrust(own, no, store)).toBe(true);
  expect(await ensureTrust(foreign, no, store)).toBe(false);
});
test("lässt sich der Startordner nicht öffnen, darf man einen anderen wählen", async () => {
  const reports: string[] = [];
  const opened = await openFirst("kaputt", {
    open: async (folder) => { if (folder === "kaputt") { process.env.PLM_TEST_REST = "x"; throw new Error("defekt"); } return folder; },
    pick: async () => "heil", report: async (text) => { reports.push(text); }
  });
  expect(opened).toBe("heil");
  expect(reports[0]).toContain("defekt");
  expect(process.env.PLM_TEST_REST).toBeUndefined();
  expect(await openFirst("kaputt", { open: async () => { throw new Error("x"); }, pick: async () => undefined, report: async () => undefined })).toBeUndefined();
});
test("ein gescheiterter Wechsel lässt keine Umgebungswerte zurück", async () => {
  const app = new FolderSwitch(await open(await tempDir()), { open: async () => { process.env.PLM_TEST_REST = "x"; throw new Error("defekt"); }, close: shutdownRuntime, pick: async () => "anderer" });
  await expect(app.handle({ type: "choose_folder" })).rejects.toThrow("defekt");
  expect(process.env.PLM_TEST_REST).toBeUndefined();
  await app.close();
}, 60_000);
test("während ein Plan geprüft wird, wechselt der Ordner nicht", async () => {
  const cwd = await tempDir();
  await writeFile(join(cwd, "PLAN.md"), "# T01 – x\n```bash\ngit add a.ts\n```\n");
  const app = new FolderSwitch(await open(cwd), { open, close: shutdownRuntime, pick: async () => tempDir() });
  const started = app.handle({ type: "start_plan", file: "PLAN.md", digest: "veraltet" }).catch((e: Error) => e.message);
  await expect(app.handle({ type: "choose_folder" })).rejects.toThrow("arbeitet noch");
  expect(await started).toContain("geändert");
  await app.close();
}, 60_000);
test("ein relativer Ordner wird vollständig gemerkt", async () => {
  const folder = await tempDir();
  const back = process.cwd();
  process.chdir(join(folder, ".."));
  try { expect(await chooseStart(relative(process.cwd(), folder), undefined, async () => undefined)).toBe(join(process.cwd(), relative(process.cwd(), folder))); }
  finally { process.chdir(back); }
});
test("das Ende verrät, ob je ein Fenster da war", async () => {
  expect(await untilClosed({ first: 20 }).done).toBe(false);
  const windows = untilClosed({ grace: 10 });
  windows.count(1); windows.count(0);
  expect(await windows.done).toBe(true);
});
