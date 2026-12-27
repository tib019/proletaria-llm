import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import { startUiServer } from "@/client/web/server";
import { findBrowser } from "@/runtime/documents/render";
import { cleanUp, create, html, idle, page, PNG, say, setup, write } from "./design-setup";

let stop: (() => void) | undefined;
// Nach jedem Schreiben misst ein echter Browser nach
setDefaultTimeout(20_000);
afterEach(async () => { stop?.(); stop = undefined; await cleanUp(); });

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
  const { hub, requests } = await setup([[write(page("<h1>Eins</h1>"))], say, wait, wait]);
  const asked = async (count: number) => { for (let i = 0; i < 1000 && requests.length < count; i += 1) await Bun.sleep(5); await Bun.sleep(20); };
  await hub.handle(create); await idle(hub);
  await hub.handle({ type: "send", text: "hallo" });
  await hub.handle(text("1", "Zwei"));
  expect(await html(hub)).toContain("Zwei");
  await asked(3); release(); await idle(hub);
  await hub.handle({ type: "design_send", name: "lesekreis", text: "größer" });
  await expect(hub.handle(text("1", "Drei"))).rejects.toThrow("gerade geändert");
  await asked(4); release(); await idle(hub);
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

test("eigenes Bild einfügen: das Modell sieht nur den Namen, die Vorschau und der Export das Bild; rückgängig geht", async () => {
  const { hub, requests } = await setup([[write(page("<main><p>eins</p></main>"))], say]);
  await hub.handle(create); await idle(hub);
  await hub.handle({ type: "design_picture", name: "lesekreis", image: { name: "garten.png", type: "image/png", data: PNG }, selected: "2" });
  expect(hub.snapshot().design!.history.undo).toBe(true);
  expect(await html(hub)).toContain("data:image/png;base64,");
  const file = String((await hub.design.export("lesekreis", "html", 1280)).bytes);
  expect(file).toContain("data:image/png;base64,");
  expect(file).not.toContain("bilder/");
  await hub.handle({ type: "design_send", name: "lesekreis", text: "x", selected: "3" }); await idle(hub);
  const sent = JSON.stringify(requests.at(-1));
  expect(sent).toMatch(/bilder\/[0-9a-f]{16}\.png/);
  expect(sent).not.toContain(";base64,");
  await expect(hub.handle({ type: "design_edit_by_hand", name: "lesekreis", op: { op: "picture", src: "bilder/0123456789abcdef.png", width: 1, height: 1 } })).rejects.toThrow("Unbekannter Handgriff");
  await expect(hub.handle({ type: "design_picture", name: "lesekreis", image: { name: "x.png", type: "image/png", data: "AAAA" } })).rejects.toThrow("Bild");
  await hub.handle({ type: "design_picture", name: "lesekreis", image: { name: "garten.png", type: "image/png", data: PNG } });
  await hub.handle({ type: "design_step_by_hand", name: "lesekreis", direction: "undo" });
  expect((await html(hub)).match(/data:image\/png;base64,/g)).toHaveLength(1);
});

test("Stil des Ordners: speichern, neuer Entwurf trägt ihn samt Logo, auf Wunsch nicht; löschen", async () => {
  const mark = page(`<svg data-logo viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="#7a1a14"/></svg>`);
  const { hub, requests } = await setup([[write(mark)], say, [write(page("<p>eins</p>"))], say, [write(page("<p>zwei</p>"))], say]);
  await hub.handle({ ...create, title: "Zeichen", kind: "logo", variants: 1 }); await idle(hub);
  const style = { colors: { grund: "#fffdf8", flaeche: "#f0e9dc", text: "#201a14", akzent: "#7a1a14" }, fonts: { titel: "serif", text: "system" }, radius: 12, logo: "zeichen" } as const;
  await expect(hub.handle({ type: "design_style", style: { ...style, radius: 99 } })).rejects.toThrow("Stil");
  await hub.handle({ type: "design_style", style });
  expect(await hub.design.style()).toEqual(style);
  await hub.handle(create); await idle(hub);
  expect(hub.snapshot().design!.colors).toEqual(Object.values(style.colors));
  expect(await html(hub)).toContain("--akzent:#7a1a14");
  expect(JSON.stringify(requests[2])).toMatch(/bilder\/[0-9a-f]{16}\.svg/);
  await hub.handle({ ...create, title: "Ohne", style: false }); await idle(hub);
  expect((await hub.design.preview("ohne", "ansehen")).html).not.toContain("--akzent");
  await hub.handle({ type: "design_style", style: null });
  expect(await hub.design.style()).toBeUndefined();
});
