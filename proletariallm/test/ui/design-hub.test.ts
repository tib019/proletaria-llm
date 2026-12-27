import { afterEach, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { createUiHub } from "@/client/web";
import { startUiServer } from "@/client/web/server";
import type { UiEvent } from "@/client/web/state";
import { createAppRuntime, shutdownRuntime, type AppRuntime } from "@/core/app/runtime";
import type { ProviderAdapter, ProviderRequest, ProviderStreamEvent } from "@/provider/core/contracts";
import { findBrowser } from "@/runtime/documents/render";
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
const html = async (hub: Hub) => (await hub.design.preview("lesekreis", "bearbeiten")).html;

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
  expect((await hub.design.preview("lesekreis", "ansehen", 2)).html).toContain("von Hand");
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
  for (const format of ["svg", "exe"]) expect((await get(`/api/design/export?name=lesekreis&format=${format}`)).status).toBe(404);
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

const byHand = (op: unknown) => ({ type: "design_edit_by_hand" as const, name: "lesekreis", op });
const back = (direction: "undo" | "redo") => ({ type: "design_step_by_hand" as const, name: "lesekreis", direction });
const text = (id: string, value: string) => byHand({ op: "text", id, part: 0, text: value });
const file = (cwd: string) => join(cwd, "design", "lesekreis", "entwurf.html");

test("Handgriffe: ohne Modell, in Reihenfolge, und vor dem nächsten Auftrag alle in der Datei", async () => {
  const seen: string[] = [];
  const { cwd, hub, requests } = await setup([[write(page("<h1>Eins</h1><p>x</p>"))], say, async () => { seen.push(await Bun.file(file(cwd)).text()); return say; }]);
  await hub.handle(create); await idle(hub);
  const before = requests.length;
  const all = Array.from({ length: 10 }, (_, i) => hub.handle(byHand({ op: "duplicate", id: "2" })).then(() => i));
  const send = hub.handle({ type: "design_send", name: "lesekreis", text: "größer" });
  expect(await Promise.all(all)).toHaveLength(10);
  expect(requests.length).toBe(before);
  await send; await idle(hub);
  expect(seen[0].match(/<p /g)).toHaveLength(11);
  expect(new Set(seen[0].match(/data-d="\d+"/g)).size).toBe(12);
  expect(hub.snapshot().design).toMatchObject({ history: { undo: false, redo: false }, versions: [1, 2] });
});
test("rückgängig und wiederholen treffen den Stand genau", async () => {
  const { cwd, hub } = await setup([[write(page("<h1>Eins</h1><p>x</p>"))], say]);
  await hub.handle(create); await idle(hub);
  const read = () => Bun.file(file(cwd)).text();
  const states = [await read()];
  for (const op of [text("1", "Zwei"), byHand({ op: "move", id: "2", next: "1", side: "before" }), byHand({ op: "delete", id: "2" })]) { await hub.handle(op); states.push(await read()); }
  expect(hub.snapshot().design!.history).toEqual({ undo: true, redo: false });
  for (const at of [2, 1, 0]) { await hub.handle(back("undo")); expect(await read()).toBe(states[at]); }
  expect(hub.snapshot().design!.history).toEqual({ undo: false, redo: true });
  await expect(hub.handle(back("undo"))).rejects.toThrow("Nichts mehr");
  for (const at of [1, 2, 3]) { await hub.handle(back("redo")); expect(await read()).toBe(states[at]); }
  await hub.handle(back("undo"));
  await hub.handle(text("1", "Drei"));
  expect(hub.snapshot().design!.history).toEqual({ undo: true, redo: false });
});
test("derselbe Handgriff kurz hintereinander zählt einmal, ein anderer nicht", async () => {
  const { hub } = await setup([[write(page("<h1>Eins</h1>"))], say]);
  await hub.handle(create); await idle(hub);
  for (const size of [20, 21, 22]) await hub.handle(byHand({ op: "style", id: "1", set: { "font-size": size } }));
  await hub.handle(byHand({ op: "style", id: "1", set: { color: "#111111" } }));
  await hub.handle(back("undo"));
  expect(await html(hub)).toContain("font-size:22px");
  await hub.handle(back("undo"));
  expect(await html(hub)).not.toContain("font-size:2");
  expect(hub.snapshot().design!.history.undo).toBe(false);
});
test("Änderung im Editor geht durch Rückgängig nicht verloren", async () => {
  const { cwd, hub } = await setup([[write(page("<h1>Eins</h1>"))], say]);
  await hub.handle(create); await idle(hub);
  await hub.handle(text("1", "Zwei"));
  await Bun.write(file(cwd), (await Bun.file(file(cwd)).text()).replace("Zwei", "Editor"));
  await expect(hub.handle(back("undo"))).rejects.toThrow("inzwischen geändert");
  expect(await html(hub)).toContain("Editor");
  expect(hub.snapshot().design!.history).toEqual({ undo: false, redo: false });
  await hub.handle(text("1", "Vier"));
  expect(await Bun.file(join(cwd, "design", "lesekreis", "fassungen", "002.html")).text()).toContain("Editor");
});
test("Fälschungen und Unpassendes ändern weder Datei noch Revision und starten nichts", async () => {
  const { cwd, hub, requests } = await setup([[write(page("<h1>Eins</h1>"))], say]);
  await hub.handle(create); await idle(hub);
  const [before, design, asked] = [await Bun.file(file(cwd)).text(), hub.snapshot().design, requests.length];
  await expect(hub.handle(byHand({ op: "style", id: "1", set: { color: "red;}</style><script>" } }))).rejects.toThrow("Unbekannter Handgriff.");
  await expect(hub.handle(text("77", "x"))).rejects.toThrow("gibt es nicht mehr");
  await expect(hub.handle({ ...text("1", "x"), name: "anderer" })).rejects.toThrow("nicht mehr offen");
  await expect(hub.handle({ ...back("undo"), direction: "__proto__" as "undo" })).rejects.toThrow("Unbekannter Handgriff.");
  expect(await Bun.file(file(cwd)).text()).toBe(before);
  expect(hub.snapshot().design).toEqual(design);
  expect(requests.length).toBe(asked);
});
test("Schließen hält Handarbeit als eine Fassung fest, ohne Änderung keine", async () => {
  const { hub } = await setup([[write(page("<h1>Eins</h1>"))], say]);
  await hub.handle(create); await idle(hub);
  void hub.handle(text("1", "Zwei"));
  await hub.handle({ type: "design_close" });
  for (let i = 0; i < 2; i += 1) {
    await hub.handle({ type: "design_open", name: "lesekreis" });
    expect(hub.snapshot().design).toMatchObject({ versions: [1, 2], history: { undo: false, redo: false } });
    await hub.handle({ type: "design_close" });
  }
});
test("Handgriffe gehen, während der Agent etwas anderes tut, aber nicht während eines Auftrags am Entwurf", async () => {
  let release = () => {};
  const wait = async () => { await new Promise<void>((done) => { release = done; }); return say; };
  const { hub } = await setup([[write(page("<h1>Eins</h1>"))], say, wait, wait]);
  await hub.handle(create); await idle(hub);
  await hub.handle({ type: "send", text: "hallo" });
  await hub.handle(text("1", "Zwei"));
  expect(await html(hub)).toContain("Zwei");
  await Bun.sleep(50); release(); await idle(hub);
  await hub.handle({ type: "design_send", name: "lesekreis", text: "größer" });
  await expect(hub.handle(text("1", "Drei"))).rejects.toThrow("gerade geändert");
  await Bun.sleep(50); release(); await idle(hub);
});

const poster = { ...create, title: "Plakat", kind: "canvas" as const, purpose: "", size: { width: 1080, height: 1350 }, blank: true };
test("Canvas leer beginnen: ohne Modell, auch während der Agent arbeitet; Neues, Kopie, PNG in genauer Größe", async () => {
  let release = () => {};
  const { cwd, hub, requests } = await setup([async () => { await new Promise<void>((done) => { release = done; }); return say; }]);
  await hub.handle({ type: "send", text: "hallo" });
  for (let i = 0; i < 100 && requests.length === 0; i += 1) await Bun.sleep(5);
  await hub.handle(poster);
  expect(hub.snapshot().design).toMatchObject({ name: "plakat", kind: "canvas", size: { width: 1080, height: 1350 }, running: false, versions: [1] });
  await hub.handle({ type: "design_edit_by_hand", name: "plakat", op: { op: "add", shape: "kreis", left: 420, top: 555 } });
  expect(await Bun.file(join(cwd, "design", "plakat", "entwurf.html")).text()).toContain("border-radius:50%");
  expect(requests).toHaveLength(1);
  release(); await idle(hub);
  await expect(hub.handle({ ...poster, size: undefined })).rejects.toThrow("Größe");
  await expect(hub.handle({ ...poster, title: " " })).rejects.toThrow("Titel");
  await expect(hub.handle({ ...poster, kind: "webseite", blank: true })).rejects.toThrow("Zweck");
  if (!findBrowser()) return;
  const { bytes } = await hub.design.export("plakat", "png", 390);
  const head = Buffer.from(bytes as Uint8Array);
  expect([head.readUInt32BE(16), head.readUInt32BE(20)]).toEqual([1080, 1350]);
}, 30_000);
test("ein langsames Bild reißt die Verbindung nicht ab", async () => {
  const { hub } = await setup([say]);
  hub.design.export = async () => { await Bun.sleep(12_500); return { bytes: "x", type: "image/png", file: "x.png" }; };
  const ui = startUiServer(hub, { port: 0, key: "k" });
  stop = () => ui.stop();
  const at = `http://127.0.0.1:${ui.port}`;
  const cookie = (await fetch(`${at}/auth?key=k`, { redirect: "manual" })).headers.get("set-cookie")!.split(";")[0];
  expect(await (await fetch(`${at}/api/design/export?name=x&format=png`, { headers: { cookie } })).text()).toBe("x");
}, 30_000);

const three = { ...create, variants: 3 as const };
const promptOf = (request: ProviderRequest) => JSON.stringify(request.messages);
test("Varianten: drei Richtungen, jede für sich, danach wählen", async () => {
  const { cwd, hub, requests } = await setup([[write(page("<p>eins</p>"))], say, [write(page("<p>zwei</p>"))], say, [write(page("<p>drei</p>"))], say, say]);
  await hub.handle(three); await idle(hub);
  const { design } = hub.snapshot();
  expect(design!.versions).toEqual([1, 2, 3]);
  expect(design!.variants).toMatchObject({ ready: [{ version: 1 }, { version: 2 }, { version: 3 }], coming: [] });
  const starts = [requests[0], requests[2], requests[4]].map(promptOf);
  expect(new Set(starts.map((s) => /Richtung: [^.]+/.exec(s)?.[0])).size).toBe(3);
  // Jede beginnt von vorn: weder Gespräch noch Quelltext der vorigen
  expect(starts[1]).not.toContain("eins");
  expect(starts[2]).not.toContain("zwei");
  await expect(hub.handle({ type: "design_send", name: "lesekreis", text: "x" })).rejects.toThrow("Variante");
  await expect(hub.handle({ type: "design_restore", name: "lesekreis", version: 1 })).rejects.toThrow("Variante");
  await expect(hub.handle({ type: "design_pick", name: "lesekreis", version: 9 })).rejects.toThrow("Variante");
  // Ungewählt geschlossen: Der Vergleich ist wieder da
  await hub.handle({ type: "design_close" });
  await hub.handle({ type: "design_open", name: "lesekreis" });
  expect(hub.snapshot().design!.variants!.ready).toHaveLength(3);
  await hub.handle({ type: "design_pick", name: "lesekreis", version: 2 });
  const picked = hub.snapshot().design!;
  expect(picked.variants).toBeUndefined();
  expect(picked.versions).toEqual([1, 2, 3, 4]);
  expect(await html(hub)).toContain("zwei");
  expect(picked.items.filter((i) => i.kind === "user")).toHaveLength(1);
  expect(await readdir(join(cwd, ".proletaria", "design"))).toEqual(["lesekreis.json"]);
  await hub.handle({ type: "design_send", name: "lesekreis", text: "größer" }); await idle(hub);
  expect(promptOf(requests[6])).toContain("zwei");
  expect(promptOf(requests[6])).not.toContain("drei</p>");
});

test("Varianten: Anhalten nach der ersten lässt genau diese wählen", async () => {
  const { hub, requests } = await setup([[write(page("<p>eins</p>"))], say, async () => { await hub.handle({ type: "stop" }); return say; }]);
  await hub.handle(three); await idle(hub);
  expect(requests).toHaveLength(3);
  expect(hub.snapshot().design!.variants).toMatchObject({ ready: [{ version: 1 }], coming: [] });
  await hub.handle({ type: "design_pick", name: "lesekreis", version: 1 });
  expect(await html(hub)).toContain("eins");
});

test("Varianten: eine misslungene fehlt, die anderen bleiben; misslingen alle, geht es gewöhnlich weiter", async () => {
  const { hub } = await setup([[write(page("<p>eins</p>"))], say, say, [write(page("<p>drei</p>"))], say]);
  await hub.handle(three); await idle(hub);
  const { variants, items } = hub.snapshot().design!;
  expect(variants!.ready.map((v) => v.version)).toEqual([1, 2]);
  expect(new Set(variants!.ready.map((v) => v.title)).size).toBe(2);
  expect(items.some((i) => i.kind === "notice" && i.text.includes("nicht zustande gekommen"))).toBe(true);
  await shutdownRuntime(runtime!);
  const none = await setup([say]);
  await none.hub.handle(three); await idle(none.hub);
  expect(none.hub.snapshot().design!.variants).toBeUndefined();
  await none.hub.handle({ type: "design_send", name: "lesekreis", text: "nochmal" }); await idle(none.hub);
  expect(promptOf(none.requests.at(-1)!)).toContain("Neue Leute einladen");
});

test("Varianten: beim Logo von selbst drei, sonst eine; andere Zahlen gelten nicht", async () => {
  const { hub, requests } = await setup([say]);
  await hub.handle({ ...create, kind: "logo" }); await idle(hub);
  expect(requests).toHaveLength(3);
  expect(requests.map(promptOf).join()).toContain("Wortmarke");
  await hub.handle(create); await idle(hub);
  expect(requests).toHaveLength(4);
  await expect(hub.handle({ ...create, variants: 40 as never })).rejects.toThrow("Varianten");
});
