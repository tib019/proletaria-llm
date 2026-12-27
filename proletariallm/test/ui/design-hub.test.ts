import { afterEach, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { createUiHub } from "@/client/web";
import { startUiServer } from "@/client/web/server";
import type { UiEvent } from "@/client/web/state";
import { createAppRuntime, shutdownRuntime, type AppRuntime } from "@/core/app/runtime";
import type { ProviderAdapter, ProviderRequest, ProviderStreamEvent } from "@/provider/core/contracts";
import { tempDir } from "../helpers";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==";
let runtime: AppRuntime | undefined;
let stop: (() => void) | undefined;
afterEach(async () => { stop?.(); stop = undefined; if (runtime) await shutdownRuntime(runtime); runtime = undefined; });

const page = (body: string) => `<!doctype html><html lang="de"><head><title>T</title></head><body>${body}</body></html>`;
const write = (html: string): ProviderStreamEvent => ({ type: "tool_call", toolName: "design_write", toolCallId: crypto.randomUUID(), input: { html, replace_all_content: true } });
const say: ProviderStreamEvent[] = [{ type: "text_delta", text: "Fertig." }, { type: "completed" }];
type Reply = ProviderStreamEvent[] | ((request: ProviderRequest) => Promise<ProviderStreamEvent[]>);

async function setup(script: Reply[]) {
  const cwd = await tempDir();
  runtime = await createAppRuntime(cwd, { providerId: "stub-local", fresh: true });
  const requests: ProviderRequest[] = [];
  const provider: ProviderAdapter = { id: "test", capabilities: { supported: [] }, async *stream(request: ProviderRequest) {
    requests.push(request);
    const reply = script[Math.min(requests.length, script.length) - 1];
    yield* typeof reply === "function" ? await reply(request) : reply;
  } };
  runtime.providerRegistry.get = () => provider;
  const hub = createUiHub(runtime);
  const events: UiEvent[] = [];
  hub.subscribe((e) => events.push(e));
  return { cwd, hub, requests, events };
}
type Hub = ReturnType<typeof createUiHub>;
const idle = async (hub: Hub) => { for (let i = 0; i < 400 && hub.busy; i += 1) await Bun.sleep(5); expect(hub.busy).toBe(false); };
const create = { type: "design_create" as const, title: "Lesekreis", kind: "webseite" as const, purpose: "Neue Leute einladen", audience: "Nachbarn", tone: "" };
const html = async (hub: Hub) => (JSON.parse(JSON.stringify(await hub.design.preview("lesekreis", "bearbeiten"))) as string);

test("anlegen: der erste Auftrag läuft gleich, die Sitzung des Agenten bleibt unberührt", async () => {
  const { cwd, hub, requests } = await setup([[write(page("<h1>Eins</h1>"))], say]);
  await hub.handle({ ...create, images: [{ name: "v.png", type: "image/png", data: PNG }] });
  expect(hub.snapshot().design).toMatchObject({ name: "lesekreis", running: true });
  expect(hub.snapshot().running).toBe(true);
  await idle(hub);
  const { design, items, running } = hub.snapshot();
  expect(running).toBe(false);
  expect(items).toEqual([]);
  expect(design).toMatchObject({ running: false, versions: [1], title: "Lesekreis" });
  expect(design!.items.map((i) => i.kind)).toEqual(["user", "tool", "assistant"]);
  expect(design!.items[0]).toMatchObject({ text: "Entwirf die Webseite „Lesekreis“.\nZweck: Neue Leute einladen\nFür wen: Nachbarn\nVorlage: siehe Bild.", images: [{ name: "v.png" }] });
  expect(requests[0].messages[0].parts.some((p) => p.type === "image" && p.data)).toBe(true);
  expect(await html(hub)).toContain("Eins");
  expect(existsSync(join(cwd, "design", "lesekreis", "entwurf.html"))).toBe(true);
  expect(existsSync(join(cwd, ".proletaria", "design", "lesekreis.json"))).toBe(true);
});

test("Gespräch und Fassungen sind nach dem Schließen wieder da, auch in einer neuen Oberfläche", async () => {
  const { hub } = await setup([[write(page("<h1>Eins</h1>"))], say, say]);
  await hub.handle(create); await idle(hub);
  await hub.handle({ type: "design_send", name: "lesekreis", text: "größer", selected: "1" }); await idle(hub);
  await hub.handle({ type: "design_close" });
  expect(hub.snapshot().design).toBeNull();
  const again = createUiHub(runtime!);
  await again.handle({ type: "design_open", name: "lesekreis" });
  expect(again.snapshot().design!.items.filter((i) => i.kind === "user").map((i) => i.kind === "user" && i.text)).toEqual([expect.stringContaining("Entwirf"), "größer"]);
  expect(again.snapshot().design!.versions).toEqual([1]);
  await expect(again.handle({ type: "design_open", name: "../../x" })).rejects.toThrow("Entwurf nicht gefunden.");
});

test("es läuft nur ein Auftrag, über alle Bereiche hinweg", async () => {
  let release = () => {};
  const { hub } = await setup([async () => { await new Promise<void>((done) => { release = done; }); return say; }, say]);
  await hub.handle(create);
  await Bun.sleep(20);
  await expect(hub.handle({ type: "send", text: "x" })).rejects.toThrow("arbeitet noch");
  await expect(hub.handle(create)).rejects.toThrow("arbeitet noch");
  await expect(hub.handle({ type: "design_send", name: "lesekreis", text: "x" })).rejects.toThrow("arbeitet noch");
  await expect(hub.handle({ type: "design_close" })).rejects.toThrow("gerade geändert");
  release();
  await idle(hub);
  expect(await hub.design.list()).toHaveLength(1);
});

test("anhalten: ohne Änderung keine Fassung, mit Änderung eine", async () => {
  const { hub } = await setup([async () => { await hub.handle({ type: "stop" }); return say; }, [write(page("<p>halb</p>"))], async () => { await hub.handle({ type: "stop" }); return say; }]);
  await hub.handle(create); await idle(hub);
  expect(hub.snapshot().design!.versions).toEqual([]);
  expect(hub.snapshot().design!.items.at(-1)).toMatchObject({ kind: "notice", text: "Angehalten." });
  await hub.handle({ type: "design_send", name: "lesekreis", text: "los" }); await idle(hub);
  expect(hub.snapshot().design!.versions).toEqual([1]);
});

test("Handarbeit bekommt vor dem Auftrag ihre eigene Fassung; zurückholen löscht nichts", async () => {
  const { cwd, hub } = await setup([[write(page("<p>eins</p>"))], say, [write(page("<p>zwei</p>"))], say]);
  await hub.handle(create); await idle(hub);
  await Bun.write(join(cwd, "design", "lesekreis", "entwurf.html"), page(`<p data-d="1">von Hand</p>`));
  await hub.handle({ type: "design_send", name: "lesekreis", text: "weiter" }); await idle(hub);
  expect(hub.snapshot().design!.versions).toEqual([1, 2, 3]);
  expect(await hub.design.preview("lesekreis", "ansehen", 2)).toContain("von Hand");
  const before = hub.snapshot().design!.revision;
  await hub.handle({ type: "design_restore", name: "lesekreis", version: 1 });
  expect(hub.snapshot().design!.versions).toEqual([1, 2, 3, 4]);
  expect(hub.snapshot().design!.revision).toBeGreaterThan(before);
  expect(await html(hub)).toContain("eins");
});

test("Fehler stehen im Gespräch des Entwurfs; Eingaben werden geprüft", async () => {
  const { hub } = await setup([[{ type: "error", message: "kaputt" }]]);
  await expect(hub.handle({ ...create, purpose: "  " })).rejects.toThrow("Titel und Zweck");
  await expect(hub.handle({ ...create, title: "x".repeat(81) })).rejects.toThrow("Höchstens 80");
  await expect(hub.handle({ ...create, images: [{ name: "k.png", type: "image/png", data: "AAAA" }] })).rejects.toThrow("kein lesbares Bild");
  expect(await hub.design.list()).toEqual([]);
  await hub.handle({ type: "set_mode", mode: "plan" });
  await expect(hub.handle(create)).rejects.toThrow("Nur planen");
  await hub.handle({ type: "set_mode", mode: "default" });
  await hub.handle(create); await idle(hub);
  expect(hub.snapshot().items).toEqual([]);
  expect(JSON.stringify(hub.snapshot().design!.items)).toContain("kaputt");
  // Abgelehnt statt gestartet: So kommt der Text zurück ins Eingabefeld
  await expect(hub.handle({ type: "design_send", name: "lesekreis", text: "x", selected: "77" })).rejects.toThrow("Das gewählte Element gibt es nicht mehr.");
  expect(hub.busy).toBe(false);
});

test("ein Sitzungswechsel lässt den offenen Entwurf stehen", async () => {
  const { hub } = await setup([[write(page("<p>eins</p>"))], say]);
  await hub.handle(create); await idle(hub);
  await hub.handle({ type: "new_session" });
  expect(hub.snapshot().design).toMatchObject({ name: "lesekreis", versions: [1] });
});

test("Server: nur angemeldet, nie als Seite, Abgelehntes kommt zum Entwurf zurück", async () => {
  const { hub } = await setup([[write(page("<p>eins</p>"))], say]);
  await hub.handle(create); await idle(hub);
  const ui = startUiServer(hub, { port: 0, key: "geheim" });
  stop = ui.stop;
  const base = `http://127.0.0.1:${ui.port}`;
  const headers = { cookie: `plm_${ui.port}=geheim` };
  const get = (path: string) => fetch(base + path, { headers });
  for (const path of ["/api/designs", "/api/design/preview?name=lesekreis", "/api/design/export?name=lesekreis"]) expect((await fetch(base + path)).status).toBe(401);
  expect(await (await get("/api/designs")).json()).toMatchObject([{ name: "lesekreis", versions: 1 }]);
  const preview = await get("/api/design/preview?name=lesekreis&mode=ansehen");
  expect(preview.headers.get("content-type")).toContain("application/json");
  expect(((await preview.json()) as { html: string }).html).toContain("Content-Security-Policy");
  for (const query of ["name=fehlt", "name=..%2F..%2Fx", "name=lesekreis&version=9"]) expect((await get(`/api/design/preview?${query}`)).status).toBe(404);
  const file = await get("/api/design/export?name=lesekreis&format=html");
  expect(file.headers.get("content-disposition")).toBe(`attachment; filename="lesekreis.html"`);
  expect(await file.text()).toBe(page("<p>eins</p>"));

  const socket = new WebSocket(`ws://127.0.0.1:${ui.port}/ws`, { headers: { ...headers, origin: base } } as never);
  const seen: UiEvent[] = [];
  socket.onmessage = (e) => { seen.push(JSON.parse(String(e.data)) as UiEvent); };
  await new Promise((done) => { socket.onopen = done; });
  socket.send(JSON.stringify({ type: "design_send", name: "anderer", text: "hallo" }));
  for (let i = 0; i < 100 && !seen.some((e) => e.type === "design_refused"); i += 1) await Bun.sleep(5);
  expect(seen.at(-1)).toEqual({ type: "design_refused", message: "Dieser Entwurf ist nicht mehr offen.", text: "hallo" });
  socket.close();
});

test("während ein Bild gespeichert wird, lässt sich der Entwurf nicht schließen, wechseln oder zurückholen", async () => {
  const { hub } = await setup([[write(page("<p>eins</p>"))], say]);
  await hub.handle({ ...create, title: "B" }); await idle(hub);
  await hub.handle(create); await idle(hub);
  const image = { name: "v.png", type: "image/png" as const, data: PNG };
  const sending = hub.handle({ type: "design_send", name: "lesekreis", text: "mit Bild", images: [image] });
  await expect(hub.handle({ type: "design_close" })).rejects.toThrow("gerade geändert");
  await expect(hub.handle({ type: "design_open", name: "b" })).rejects.toThrow("gerade geändert");
  await expect(hub.handle({ type: "design_restore", name: "lesekreis", version: 1 })).rejects.toThrow("arbeitet noch");
  await sending; await idle(hub);
  expect(hub.snapshot()).toMatchObject({ running: false, design: { name: "lesekreis", running: false } });
  expect(JSON.stringify(hub.snapshot().design!.items)).toContain("mit Bild");
});
test("ein neuer Entwurf mit altem Namen erbt kein altes Gespräch", async () => {
  const { cwd, hub } = await setup([[write(page("<p>alt</p>"))], say]);
  await hub.handle({ ...create, purpose: "uralter Zweck" }); await idle(hub);
  await hub.handle({ type: "design_close" });
  await rm(join(cwd, "design", "lesekreis"), { recursive: true });
  await hub.handle(create); await idle(hub);
  expect(JSON.stringify(hub.snapshot().design!.items)).not.toContain("uralter");
  expect((await readdir(join(cwd, ".proletaria", "design"))).length).toBe(2);
});
