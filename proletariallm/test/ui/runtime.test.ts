import { afterEach, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createUiHub } from "@/client/web";
import { createAppRuntime, shutdownRuntime, type AppRuntime } from "@/core/app/runtime";
import { tempDir } from "../helpers";

let runtime: AppRuntime | undefined;
afterEach(async () => { if (runtime) await shutdownRuntime(runtime); runtime = undefined; });

const idle = async (hub: ReturnType<typeof createUiHub>) => { for (let i = 0; i < 400 && hub.snapshot().running; i += 1) await Bun.sleep(10); expect(hub.snapshot().running).toBe(false); };

test("mit echter Laufzeit: Auftrag, neue Sitzung, alte Sitzung wieder öffnen, Einstellungen", async () => {
  runtime = await createAppRuntime(await tempDir(), { providerId: "stub-local", fresh: true });
  const hub = createUiHub(runtime);
  const first = hub.snapshot().status.sessionId;
  await hub.handle({ type: "send", text: "Hallo Agent" });
  await idle(hub);
  expect(hub.snapshot().items[0]).toMatchObject({ kind: "user", text: "Hallo Agent" });
  expect(hub.snapshot().items.length).toBeGreaterThan(1);

  await hub.handle({ type: "new_session" });
  expect(hub.snapshot().items).toEqual([]);
  expect(hub.snapshot().status.sessionId).not.toBe(first);
  expect((await hub.sessions()).map((s) => s.title)).toEqual(["Hallo Agent"]);

  await hub.handle({ type: "open_session", id: first });
  expect(hub.snapshot().status.sessionId).toBe(first);
  expect(hub.snapshot().items[0]).toMatchObject({ text: "Hallo Agent" });
  expect((await runtime.stateRepository.loadAppState())!.currentSessionId as string).toBe(first);
  await expect(hub.handle({ type: "open_session", id: "../../geheim" })).rejects.toThrow("Sitzung nicht gefunden");

  await hub.handle({ type: "set_mode", mode: "plan" });
  await hub.handle({ type: "set_reasoning", value: "off" });
  expect(hub.snapshot().status).toMatchObject({ mode: "plan", reasoning: "off" });
  expect(runtime.appStore.getState().permissionContext.mode).toBe("plan");
  expect((await hub.info()).tools.length).toBeGreaterThan(5);
}, 60_000);

test("/plan läuft wie im Terminal und meldet Fehler im Verlauf", async () => {
  runtime = await createAppRuntime(await tempDir(), { providerId: "stub-local", fresh: true });
  const hub = createUiHub(runtime);
  await hub.handle({ type: "send", text: "/plan fehlt.md" });
  await idle(hub);
  expect(JSON.stringify(hub.snapshot().items)).toContain("Plan nicht gefunden");
}, 60_000);

test("mit echter Laufzeit: Bild wird gespeichert und bleibt nach dem Öffnen sichtbar, ein defektes hinterlässt nichts", async () => {
  const cwd = await tempDir();
  runtime = await createAppRuntime(cwd, { providerId: "stub-local", fresh: true });
  const hub = createUiHub(runtime);
  const good = { name: "a.png", type: "image/png" as const, data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==" };
  await expect(hub.handle({ type: "send", text: "sieh", images: [good, { ...good, data: "AAAA" }] })).rejects.toThrow("Das ist kein lesbares Bild.");
  expect(hub.snapshot().items).toEqual([]);
  expect(existsSync(join(cwd, ".proletaria", "images"))).toBe(false);
  expect(hub.busy).toBe(false);

  await hub.handle({ type: "send", text: "", images: [good] });
  await idle(hub);
  const [first] = hub.snapshot().items;
  const image = first.kind === "user" ? first.images![0] : undefined;
  expect((await hub.image(image!.id))?.type).toBe("image/png");
  const session = hub.snapshot().status.sessionId;
  await hub.handle({ type: "new_session" });
  expect((await hub.sessions()).map((s) => s.title)).toEqual(["Bild: a.png"]);
  await hub.handle({ type: "open_session", id: session });
  expect(hub.snapshot().items[0]).toMatchObject({ kind: "user", images: [{ name: "a.png" }] });
}, 60_000);
