import { afterEach, describe, expect, test } from "bun:test";
import { startUiServer, type UiBackend } from "@/client/web/server";
import { AntiKiError } from "@/client/web/anti-ki";
import type { ClientMessage, UiEvent } from "@/client/web/state";

let stop: (() => void) | undefined;
afterEach(() => { stop?.(); stop = undefined; });

function start() {
  const received: ClientMessage[] = [];
  const listeners = new Set<(event: UiEvent) => void>();
  const backend = {
    snapshot: () => ({ items: [] }),
    subscribe: (fn: (event: UiEvent) => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
    handle: async (message: ClientMessage) => { received.push(message); },
    antiKi: async (view: string) => { if (view === "graph") throw new AntiKiError("database", "Die Datenbank läuft nicht."); return { view }; },
    plans: async () => [],
    plan: async () => { throw new Error("Plan nicht gefunden"); },
    sessions: async () => [],
    image: async (id: string) => (id === "da.png" ? { bytes: new Uint8Array([1]), type: "image/png" } : undefined),
    info: () => ({ tools: 3 })
  } as unknown as UiBackend;
  const ui = startUiServer(backend, { port: 0, key: "geheim" });
  stop = ui.stop;
  const base = `http://127.0.0.1:${ui.port}`;
  return { ui, base, received, listeners, cookie: `plm_${ui.port}=geheim` };
}
const connect = (port: number, headers: Record<string, string>) => new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers } as never);
const outcome = (socket: WebSocket) => new Promise<string>((done) => { socket.onmessage = (e) => done(String(e.data)); socket.onerror = () => done("abgelehnt"); });

describe("Zugriff auf die Oberfläche", () => {
  test("ohne Schlüssel gibt es weder Daten noch Verbindung", async () => {
    const { ui, base } = start();
    expect((await fetch(`${base}/api/info`)).status).toBe(401);
    expect((await fetch(`${base}/auth?key=falsch`)).status).toBe(401);
    expect(await outcome(connect(ui.port, { origin: base }))).toBe("abgelehnt");
  });
  test("der Schlüssel aus der Adresse wird zum Cookie, danach steht er nicht mehr in der Adresse", async () => {
    const { ui, base, cookie } = start();
    const response = await fetch(ui.url, { redirect: "manual" });
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/");
    expect(response.headers.get("set-cookie")).toContain(`${cookie}; HttpOnly; SameSite=Strict`);
    expect(await (await fetch(`${base}/api/info`, { headers: { cookie } })).json()).toEqual({ tools: 3 });
  });
  test("eine fremde Webseite kommt auch mit Cookie nicht herein", async () => {
    const { ui, base, cookie } = start();
    expect((await fetch(`${base}/api/info`, { headers: { cookie, origin: "http://boese.example" } })).status).toBe(403);
    expect((await fetch(`${base}/api/info`, { headers: { cookie, host: "boese.example" } })).status).toBe(403);
    expect(await outcome(connect(ui.port, { cookie, origin: "http://boese.example" }))).toBe("abgelehnt");
    expect(await outcome(connect(ui.port, { cookie }))).toBe("abgelehnt");
  });
  test("angemeldet: erst der ganze Stand, dann Ereignisse; Nachrichten kommen an", async () => {
    const { ui, base, cookie, received, listeners } = start();
    const socket = connect(ui.port, { cookie, origin: base });
    expect(JSON.parse(await outcome(socket))).toEqual({ type: "reset", state: { items: [] } });
    const next = outcome(socket);
    for (const fn of listeners) fn({ type: "notice", level: "info", text: "hallo" } as UiEvent);
    expect(JSON.parse(await next).text).toBe("hallo");
    socket.send(JSON.stringify({ type: "stop" }));
    await Bun.sleep(50);
    expect(received).toEqual([{ type: "stop" }]);
    socket.close();
    await Bun.sleep(50);
    expect(listeners.size).toBe(0);
  });
  test("die Startseite wird samt Skript ausgeliefert", async () => {
    const { base } = start();
    const html = await (await fetch(base)).text();
    const script = /src="([^"]+)"/.exec(html)![1];
    expect((await fetch(new URL(script, base))).status).toBe(200);
  });
});
test("ein abgelehnter Auftrag kommt zurück, damit der Text nicht verloren geht", async () => {
  const backend = { snapshot: () => ({ items: [] }), subscribe: () => () => undefined, handle: async () => { throw new Error("Der Agent arbeitet noch."); } } as unknown as UiBackend;
  const ui = startUiServer(backend, { port: 0, key: "geheim" });
  stop = ui.stop;
  const events: Array<{ type: string; text?: string }> = [];
  const socket = connect(ui.port, { cookie: `plm_${ui.port}=geheim`, origin: `http://127.0.0.1:${ui.port}` });
  socket.onmessage = (e) => { events.push(JSON.parse(String(e.data))); };
  await new Promise((done) => { socket.onopen = done; });
  socket.send(JSON.stringify({ type: "send", text: "langer Text" }));
  for (let i = 0; i < 100 && events.length < 3; i += 1) await Bun.sleep(10);
  expect(events.slice(1)).toEqual([{ type: "notice", level: "error", text: "Der Agent arbeitet noch." }, { type: "returned", text: "langer Text" }] as never);
  socket.close();
});
test("Bilder nur angemeldet, unbekannte gibt es nicht", async () => {
  const { base, cookie } = start();
  expect((await fetch(`${base}/api/image?id=da.png`)).status).toBe(401);
  const response = await fetch(`${base}/api/image?id=da.png`, { headers: { cookie } });
  expect(response.headers.get("content-type")).toBe("image/png");
  expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  expect((await fetch(`${base}/api/image?id=..%2Fgeheim`, { headers: { cookie } })).status).toBe(404);
});
test("ein abgelehnter Auftrag bringt auch seine Bilder zurück", async () => {
  const backend = { snapshot: () => ({ items: [] }), subscribe: () => () => undefined, handle: async () => { throw new Error("Der Agent arbeitet noch."); } } as unknown as UiBackend;
  const ui = startUiServer(backend, { port: 0, key: "geheim" });
  stop = ui.stop;
  const events: unknown[] = [];
  const socket = connect(ui.port, { cookie: `plm_${ui.port}=geheim`, origin: `http://127.0.0.1:${ui.port}` });
  socket.onmessage = (e) => { events.push(JSON.parse(String(e.data))); };
  await new Promise((ready) => { socket.onopen = ready; });
  const images = [{ name: "a.png", type: "image/png", data: "AA" }];
  socket.send(JSON.stringify({ type: "send", text: "", images }));
  for (let i = 0; i < 100 && events.length < 3; i += 1) await Bun.sleep(10);
  expect(events[2]).toEqual({ type: "returned", text: "", images });
  socket.close();
});

test("Abfragen an anti-ki: nur angemeldet, nur bekannte Bereiche, Fehler mit Grund", async () => {
  const { base, cookie } = start();
  const get = (view: string, headers: Record<string, string> = { cookie }) => fetch(`${base}/api/anti-ki/${view}`, { headers });
  expect((await get("graph", {})).status).toBe(401);
  const off = await get("graph");
  expect([off.status, await off.json()]).toEqual([503, { reason: "database", message: "Die Datenbank läuft nicht." }]);
  expect(await (await get("sources?limit=5")).json()).toEqual({ view: "sources" });
  for (const view of ["__proto__", "constructor", "unsinn", ""]) expect((await get(view)).status).toBe(404);
});
