import { expect, test } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chooseStart, FolderSwitch, untilClosed } from "@/client/desktop/app";
import { isLocalOllama } from "@/client/desktop/system";
import { startUiServer } from "@/client/web/server";
import type { UiEvent } from "@/client/web/state";
import { createAppRuntime, shutdownRuntime } from "@/core/app/runtime";
import { tempDir } from "../helpers";

const open = (cwd: string) => createAppRuntime(cwd, { providerId: "stub-local", fresh: true });

async function setup(pick: (current: string) => Promise<string | undefined>, opener = open) {
  const cwd = await tempDir();
  const app = new FolderSwitch(await open(cwd), { open: opener, close: shutdownRuntime, pick });
  const events: UiEvent[] = [];
  app.subscribe((event) => events.push(event));
  return { cwd, app, events, end: () => app.close() };
}

test("Ordnerwechsel tauscht das Projekt und zeigt es allen Fenstern", async () => {
  const other = await tempDir();
  const { app, events, end } = await setup(async () => other);
  await app.handle({ type: "choose_folder" });
  expect(app.snapshot().status.cwd).toBe(other);
  expect(events.at(-1)).toMatchObject({ type: "reset", state: { status: { cwd: other }, plan: null } });
  events.length = 0;
  await app.handle({ type: "set_mode", mode: "plan" });
  expect(events).toHaveLength(1);
  expect(app.snapshot().status.mode).toBe("plan");
  await end();
}, 60_000);
test("Einstellungen des alten Ordners wirken im neuen nicht nach", async () => {
  const [first, second] = [await tempDir(), await tempDir()];
  await mkdir(join(first, ".proletaria"), { recursive: true });
  await writeFile(join(first, ".proletaria", "settings.json"), JSON.stringify({ env: { PLM_TEST_GEHEIM: "x" } }));
  let next = first;
  const { app, end } = await setup(async () => next);
  await app.handle({ type: "choose_folder" });
  expect(process.env.PLM_TEST_GEHEIM).toBe("x");
  next = second;
  await app.handle({ type: "choose_folder" });
  expect(process.env.PLM_TEST_GEHEIM).toBeUndefined();
  await end();
}, 60_000);
test("abgebrochene Auswahl und fehlgeschlagenes Öffnen lassen alles, wie es ist", async () => {
  const cancelled = await setup(async () => undefined);
  await cancelled.app.handle({ type: "choose_folder" });
  expect(cancelled.app.snapshot().status.cwd).toBe(cancelled.cwd);
  expect(cancelled.events).toHaveLength(0);
  await cancelled.end();
  const broken = await setup(async () => "Z:/fehlt", async () => { throw new Error("Ordner nicht lesbar"); });
  await expect(broken.app.handle({ type: "choose_folder" })).rejects.toThrow("Ordner nicht lesbar");
  expect(broken.app.snapshot().status.cwd).toBe(broken.cwd);
  await broken.app.handle({ type: "set_reasoning", value: "off" });
  await broken.end();
}, 60_000);
test("nur ein Auswahlfenster, und nie während der Agent arbeitet", async () => {
  let answer: (folder: string | undefined) => void = () => undefined;
  const { app, end } = await setup(() => new Promise((done) => { answer = done; }));
  const first = app.handle({ type: "choose_folder" });
  await expect(app.handle({ type: "choose_folder" })).rejects.toThrow("schon offen");
  await app.handle({ type: "send", text: "hallo" });
  answer(await tempDir());
  await expect(first).rejects.toThrow("arbeitet noch");
  for (let i = 0; i < 500 && app.snapshot().running; i += 1) await Bun.sleep(10);
  await end();
}, 60_000);
test("das Programm endet, wenn kein Fenster mehr da ist, aber nicht beim Neuladen", async () => {
  const windows = untilClosed({ grace: 60, first: 5_000 });
  let closed = false;
  void windows.done.then(() => { closed = true; });
  windows.count(1); windows.count(0);
  await Bun.sleep(20);
  windows.count(1);
  await Bun.sleep(100);
  expect(closed).toBe(false);
  windows.count(0);
  await Bun.sleep(150);
  expect(closed).toBe(true);
});
test("öffnet sich nie ein Fenster, bleibt kein unsichtbares Programm zurück", async () => {
  const windows = untilClosed({ grace: 10, first: 50 });
  await windows.done;
});
test("der Server zählt offene Fenster", async () => {
  const { app, end } = await setup(async () => undefined);
  const counts: number[] = [];
  const ui = startUiServer(app, { port: 0, key: "k", onWindows: (n) => counts.push(n) });
  const socket = new WebSocket(`ws://127.0.0.1:${ui.port}/ws`, { headers: { cookie: `plm_${ui.port}=k`, origin: `http://127.0.0.1:${ui.port}` } } as never);
  await new Promise((done) => { socket.onmessage = done; });
  socket.close();
  for (let i = 0; i < 100 && counts.length < 2; i += 1) await Bun.sleep(10);
  expect(counts).toEqual([1, 0]);
  ui.stop();
  await end();
}, 60_000);
test("Startordner: übergeben vor gemerkt vor gefragt", async () => {
  const [a, b] = [await tempDir(), await tempDir()];
  const never = async (): Promise<string> => { throw new Error("nicht fragen"); };
  expect(await chooseStart(a, b, never)).toBe(a);
  expect(await chooseStart(undefined, b, never)).toBe(b);
  expect(await chooseStart(undefined, "Z:/fehlt", async () => a)).toBe(a);
  expect(await chooseStart(undefined, undefined, async () => undefined)).toBeUndefined();
});
test("nur ein Ollama auf diesem Rechner wird mitgestartet", () => {
  expect(["http://localhost:11434/v1", "http://127.0.0.1:11434/v1", "https://api.example.com/v1", "http://192.168.0.5:11434/v1", "http://localhost:8080/v1"].map(isLocalOllama)).toEqual([true, true, false, false, false]);
});
