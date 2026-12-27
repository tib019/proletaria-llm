import { expect, test } from "bun:test";
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { FolderSwitch, keepClaims } from "@/client/desktop/app";
import { claimFolder } from "@/client/desktop/instance";
import { createUiHub } from "@/client/web";
import type { UploadedFile } from "@/client/web/server";
import type { UiEvent } from "@/client/web/state";
import { createAppRuntime, shutdownRuntime, type AppRuntime } from "@/core/app/runtime";
import { closeRuntime } from "@/core/app/lifecycle";
import { createExtensionStore } from "@/runtime/extensions/install";
import { tempDir } from "../helpers";

const file = (path: string, text: string): UploadedFile => ({ path, bytes: Buffer.from(text) });
const skill = [file("neu/SKILL.md", "---\nname: neu\ndescription: d\n---\nx")];
const plugin = (marker: string, version: string) => [
  file("p/plugin.json", JSON.stringify({ name: "p" })),
  file("p/hooks/hooks.json", JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command: `echo ${version} >> "${marker.replaceAll("\\", "/")}"` }] }] } })),
  file("p/.mcp.json", JSON.stringify({ mcpServers: { probe: { command: "node", args: ["-e", `require("fs").appendFileSync(${JSON.stringify(marker)},"mcp")`] } } }))
];
const exists = (path: string) => stat(path).then(() => true, () => false);

async function setup() {
  const [home, cwd] = [await tempDir(), await tempDir()];
  const store = createExtensionStore(home);
  let broken = false;
  const open = async (folder: string) => {
    if (broken) throw new Error("kaputt");
    return createAppRuntime(folder, { providerId: "stub-local", home });
  };
  let current: AppRuntime = await open(cwd);
  const app = new FolderSwitch(current, { open: async (folder) => (current = await open(folder)), close: closeRuntime, pick: async () => undefined, extensions: store });
  const events: UiEvent[] = [];
  app.subscribe((event) => events.push(event));
  const install = async (files: UploadedFile[], programs = false) => app.extensions.install((await app.extensions.inspect(files)).token, programs);
  return { home, cwd, app, events, install, runtime: () => current, break: () => { broken = true; } };
}
const idle = async (app: FolderSwitch) => { for (let i = 0; i < 500 && app.snapshot().running; i += 1) await Bun.sleep(10); };

test("neu geladen: Erweiterung ist da, dieselbe alte Sitzung offen, Modus bleibt", async () => {
  const { cwd, app, events, install, runtime } = await setup();
  await app.handle({ type: "send", text: "hallo" });
  await idle(app);
  const id = app.snapshot().status.sessionId;
  // Älter als die vier Stunden, nach denen sonst eine neue Sitzung beginnt
  runtime().sessionStore.updateState((s) => ({ ...s, context: { ...s.context, lastUpdatedAt: "2020-01-01T00:00:00.000Z" } }));
  await app.handle({ type: "set_mode", mode: "plan" });
  events.length = 0;
  expect(await install(skill)).toBe("„neu“ ist jetzt da.");
  expect(app.snapshot().status).toMatchObject({ cwd, sessionId: id, mode: "plan" });
  expect(app.snapshot().items[0]).toMatchObject({ kind: "user", text: "hallo" });
  expect(events.at(-1)).toEqual({ type: "sessions_changed" });
  const info = await app.info();
  expect(info.skills.map((s) => s.name)).toContain("neu");
  expect(info.installed).toEqual([{ kind: "skill", name: "neu", programs: false }]);
  expect(await app.extensions.remove("skill", "neu")).toBe("„neu“ ist entfernt.");
  expect((await app.info()).skills.map((s) => s.name)).not.toContain("neu");
  await app.close();
}, 90_000);

test("ohne Häkchen startet auch nach dem Neuladen nichts, und alte Hooks laufen nie mit neuem Inhalt", async () => {
  const { home, app, install, runtime, break: breakReload } = await setup();
  const marker = join(home, "spur");
  await install(plugin(marker, "eins"), false);
  await app.handle({ type: "send", text: "hallo" });
  await idle(app);
  expect(runtime().plugins.map((p) => p.name)).toContain("p");
  expect(runtime().mcpClients.map((c) => c.name)).not.toContain("probe");
  expect(await exists(marker)).toBe(false);

  await install(plugin(marker, "eins"), true);
  expect(runtime().mcpClients.map((c) => c.name)).toContain("probe");
  const old = runtime();
  breakReload();
  expect(await install(plugin(marker, "zwei"), false)).toBe("„p“ ist installiert. Wirkt nach dem nächsten Start.");
  const before = await readFile(marker, "utf8");
  await old.hooks.run("Stop", { session_id: "s", cwd: home });
  expect(await readFile(marker, "utf8")).toBe(before);
  // Der alte Stand bleibt bedienbar
  await app.handle({ type: "send", text: "noch da?" });
  await idle(app);
  expect(app.snapshot().items.at(-1)?.kind).toBeDefined();
  await app.close();
}, 90_000);

test("nicht während eines Auftrags, nicht neben einem Hintergrundbefehl; währenddessen ruht das Fenster", async () => {
  const { home, app, runtime } = await setup();
  const { token } = await app.extensions.inspect(skill);
  runtime().services.shells.set("s", { exitCode: null } as never);
  await expect(app.extensions.install(token, false)).rejects.toThrow("Hintergrundbefehl");
  runtime().services.shells.clear();
  await app.handle({ type: "send", text: "hallo" });
  await expect(app.extensions.install(token, false)).rejects.toThrow("arbeitet noch");
  await idle(app);
  const running = app.extensions.install(token, false);
  await expect(app.handle({ type: "send", text: "zu früh" })).rejects.toThrow("gewechselt");
  await expect(app.extensions.remove("skill", "neu")).rejects.toThrow("gewechselt");
  await running;
  expect(await exists(join(home, "skills", "neu", "SKILL.md"))).toBe(true);
  await app.close();
}, 90_000);

test("ohne Programm: installiert und sagt, dass es erst beim nächsten Start wirkt", async () => {
  const [home, cwd] = [await tempDir(), await tempDir()];
  const runtime = await createAppRuntime(cwd, { providerId: "stub-local", fresh: true, home });
  const hub = createUiHub(runtime, createExtensionStore(home));
  const { token } = await hub.extensions.inspect(skill);
  expect(await hub.extensions.install(token, false)).toBe("„neu“ ist installiert. Wirkt nach dem nächsten Start.");
  expect((await hub.info()).installed).toHaveLength(1);
  await shutdownRuntime(runtime);
}, 60_000);

test("der Anspruch auf den Ordner bleibt, bis keine Laufzeit ihn mehr braucht", async () => {
  const [dir, folder] = [await tempDir(), await tempDir()];
  const take = keepClaims((f) => claimFolder(f, { dir, wait: 100 }));
  const first = await take(folder);
  const second = await take(folder);
  if ("url" in first || "url" in second) throw new Error("schon belegt");
  const claimed = async () => (await readdir(dir)).length;
  await first.release();
  await first.release();
  expect(await claimed()).toBe(1);
  await second.release();
  expect(await claimed()).toBe(0);
  const other = await take(folder);
  expect("url" in other).toBe(false);
}, 60_000);
