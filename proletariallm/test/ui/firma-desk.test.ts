import { afterEach, expect, test } from "bun:test";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { FirmaDesk } from "@/client/web/firma";
import { applyFirma, type FirmaEvent, type FirmaState } from "@/client/web/firma-state";
import { startUiServer, type UiBackend } from "@/client/web/server";
import { emptyState } from "@/client/web/state";
import { FolderSwitch } from "@/client/desktop/app";
import { openFirma } from "@/client/desktop/firma";
import { createAppRuntime, shutdownRuntime } from "@/core/app/runtime";
import { Firma } from "@/core/firma/firma";
import type { WorkerEvent } from "@/core/firma/protocol";
import { project } from "../firma/model";
import { tempDir } from "../helpers";

const ends: Array<() => unknown> = [];
afterEach(async () => { for (const end of ends.splice(0).reverse()) await end(); });

async function desk() {
  const root = await tempDir("plm-firma-");
  const folder = await project("http://127.0.0.1:1/v1");
  let emit: (event: WorkerEvent) => void = () => undefined;
  let finish: (errors: string) => void = () => undefined;
  const made = new FirmaDesk((hooks) => new Firma({
    ...hooks, root, projects: async () => [folder], trusted: async () => true, free: () => true,
    ask: async () => JSON.stringify({ name: "Agentur", stil: "hell", raeume: [{ id: "eins", name: "Eins", art: "workspace", projekt: "P1", stellen: [{ rolle: "entwickler", anzahl: 1 }] }] }),
    start: (_file, onEvent) => { emit = onEvent; const done = new Promise<string>((resolve) => { finish = resolve; }); return { done, go: () => undefined, stop: () => finish("") }; }
  }));
  await made.load();
  ends.push(() => made.close());
  return { desk: made, emit: (event: WorkerEvent) => emit(event), finish: (text: string) => finish(text) };
}
const until = async (check: () => boolean) => { for (let i = 0; i < 400 && !check(); i += 1) await Bun.sleep(10); expect(check()).toBe(true); };

test("Fenster rechnen denselben Stand aus wie der Server, auch nach einem Absturz des Prozesses", async () => {
  const { desk: firma, emit, finish } = await desk();
  let window: FirmaState | null = structuredClone(firma.snapshot());
  firma.subscribe((event: FirmaEvent) => { window = applyFirma(window, structuredClone(event)); });
  await firma.handle({ type: "firma_propose", wunsch: "Los" });
  await firma.handle({ type: "firma_adopt", projekte: {}, umzug: {} });
  await firma.handle({ type: "firma_assign", an: "eins", auftrag: "Login bauen" });
  await until(() => firma.snapshot().view.auftraege[0]?.workspace !== undefined);
  await Bun.sleep(50);
  emit({ type: "model", model: "attrappe" });
  emit({ type: "step", step: { type: "text", text: "Ich lese" } });
  expect(firma.snapshot().jobs[0]).toMatchObject({ title: "Login bauen", status: "running", items: [{ text: "Ich lese" }] });
  finish("abgestürzt");
  await until(() => firma.snapshot().view.auftraege[0].status === "gescheitert");
  expect(firma.snapshot().jobs[0].status).toBe("failed");
  expect(JSON.stringify(window)).toBe(JSON.stringify(firma.snapshot()));
});

const socketTo = (port: number) => new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { cookie: `plm_${port}=geheim`, origin: `http://127.0.0.1:${port}` } } as never);

test("Server: Stand beim Verbinden, Ablehnung nur an das fragende Fenster, Diff nur mit Schlüssel", async () => {
  const { desk: firma } = await desk();
  const backend = { snapshot: () => emptyState(), subscribe: () => () => undefined, handle: async () => { throw new Error("falsch abgebogen"); }, firma } as unknown as UiBackend;
  const ui = startUiServer(backend, { port: 0, key: "geheim" });
  ends.push(ui.stop);
  const [a, b] = [socketTo(ui.port), socketTo(ui.port)];
  const got: Record<string, Array<{ type: string; message?: string }>> = { a: [], b: [] };
  a.onmessage = (e) => got.a.push(JSON.parse(String(e.data)));
  b.onmessage = (e) => got.b.push(JSON.parse(String(e.data)));
  await until(() => got.a.length === 2 && got.b.length === 2);
  expect(got.a.map((event) => event.type)).toEqual(["reset", "firma"]);
  a.send(JSON.stringify({ type: "firma_accept", id: "fehlt" }));
  await until(() => got.a.some((event) => event.type === "firma_refused"));
  expect(got.a.find((event) => event.type === "firma_refused")).toMatchObject({ message: expect.stringContaining("gibt es nicht mehr"), request: { type: "firma_accept", id: "fehlt" } });
  expect(got.b.some((event) => event.type === "firma_refused")).toBe(false);
  expect((await fetch(`http://127.0.0.1:${ui.port}/api/firma/diff?id=x`)).status).toBe(401);
  expect((await fetch(`http://127.0.0.1:${ui.port}/api/firma/diff?id=x`, { headers: { cookie: `plm_${ui.port}=geheim` } })).status).toBe(404);
  a.close(); b.close();
});
test("ohne Firma lehnt der Server Firma-Nachrichten ab, statt sie dem Chat zu geben", async () => {
  const backend = { snapshot: () => emptyState(), subscribe: () => () => undefined, handle: async () => { throw new Error("falsch abgebogen"); } } as unknown as UiBackend;
  const ui = startUiServer(backend, { port: 0, key: "geheim" });
  ends.push(ui.stop);
  const got: Array<{ type: string; message?: string }> = [];
  const socket = socketTo(ui.port);
  socket.onmessage = (e) => got.push(JSON.parse(String(e.data)));
  await until(() => got.length === 1);
  socket.send(JSON.stringify({ type: "firma_pause", on: true }));
  await until(() => got.length === 2);
  expect(got[1]).toEqual({ type: "firma_refused", message: "Die Firma ist hier nicht offen.", request: { type: "firma_pause", on: true } });
  socket.close();
});
test("Programm: die Firma überlebt den Ordnerwechsel, ein zweites Programm bekommt einen Hinweis", async () => {
  const [one, two, root] = [await tempDir(), await tempDir(), join(await tempDir(), "firma")];
  const open = (cwd: string) => createAppRuntime(cwd, { providerId: "stub-local", fresh: true });
  const app = new FolderSwitch(await open(one), { open, close: shutdownRuntime, pick: async () => two });
  let released = 0;
  const claim = async () => ({ publish: async () => undefined, release: async () => { released += 1; } });
  await openFirma(app, { env: {}, address: "x", claim, root });
  const before = app.firma;
  expect(before).toBeDefined();
  expect((await app.info()).firma).toEqual({ hinweis: undefined });
  await app.handle({ type: "choose_folder" });
  expect(app.firma).toBe(before);
  await app.close();
  expect(released).toBe(1);

  const second = new FolderSwitch(await open(one), { open, close: shutdownRuntime, pick: async () => two });
  await openFirma(second, { env: {}, address: "x", claim: async () => ({ url: "http://x" }), root });
  expect(second.firma).toBeUndefined();
  expect((await second.info()).firma!.hinweis).toContain("anderen Fenster");
  await second.close();
}, 60_000);

test("Server: Pläne eines Raums ansehen und vergeben, fremde Ordner nicht", async () => {
  const { desk: firma } = await desk();
  await firma.handle({ type: "firma_propose", wunsch: "Los" });
  await firma.handle({ type: "firma_adopt", projekte: {}, umzug: {} });
  await until(() => firma.snapshot().view.firma !== null);
  const [folder] = firma.snapshot().view.bekannt;
  await writeFile(join(folder, "plan.md"), "# Regeln\n\n# T01 – Eins\n\n```bash\ngit add a.txt\ngit commit -m \"feat: Eins\"\n```\n");
  const backend = { snapshot: () => emptyState(), subscribe: () => () => undefined, firma } as unknown as UiBackend;
  const ui = startUiServer(backend, { port: 0, key: "geheim" });
  ends.push(ui.stop);
  const get = (path: string, query: Record<string, string>, cookie = `plm_${ui.port}=geheim`) => fetch(`http://127.0.0.1:${ui.port}/api/firma/${path}?${new URLSearchParams(query)}`, { headers: { cookie } });
  expect(await (await get("plans", { projekt: folder })).json()).toMatchObject([{ file: "plan.md", tasks: 1, committed: 0 }]);
  const plan = (await (await get("plan", { projekt: folder, datei: "plan.md" })).json()) as { digest: string; tasks: unknown[] };
  expect(plan.tasks).toHaveLength(1);
  expect((await get("plans", { projekt: folder }, "")).status).toBe(401);
  const foreign = await get("plans", { projekt: "C:/fremd" });
  expect([foreign.status, await foreign.text()]).toEqual([404, "Dieses Projekt gehört zu keinem Raum."]);
  expect((await get("plan", { projekt: folder, datei: "../plan.md" })).status).toBe(404);
  await expect(firma.handle({ type: "firma_plan", an: "eins", datei: "plan.md", digest: "alt" })).rejects.toThrow("geändert, seit du ihn angesehen hast");
  await firma.handle({ type: "firma_plan", an: "eins", datei: "plan.md", digest: plan.digest });
  await until(() => firma.snapshot().view.auftraege[0]?.plan?.datei === "plan.md");
});
