import { expect, test } from "bun:test";
import { mkdir, readdir, symlink } from "node:fs/promises";
import { join } from "node:path";
import { applyOp, assignIds, blankCanvas, createDesignStore, elementSource, slug, stripIds } from "@/core/design";
import { tempDir } from "./helpers";

const page = (body: string) => `<!doctype html><html lang="de"><head><title>T</title></head><body>${body}</body></html>`;
const setup = async () => { const cwd = await tempDir(); return { cwd, store: createDesignStore(cwd) }; };
const input = { title: "Mein Kreis", kind: "webseite" as const, purpose: "Einladen" };

test("Namen werden zu harmlosen Ordnernamen", () => {
  expect(slug("Café Größe & Co.")).toBe("cafe-groesse-co");
  expect(slug("../../x")).toBe("x");
  expect(slug("CON")).toBe("entwurf-con");
  expect(slug("com1")).toBe("entwurf-com1");
  expect(slug("✨")).toBe("entwurf");
  expect(slug("a".repeat(39) + " b".repeat(9))).toBe("a".repeat(39));
});

test("Kennungen: alte bleiben, doppelte und fehlende werden vergeben, der Rest bleibt", () => {
  const a = assignIds(`<body><p data-d="7">x</p><h1>Größe &amp; Maß</h1><p data-d="7">y</p><script>1<2</script></body>`);
  expect(a).toBe(`<body><p data-d="7">x</p><h1 data-d="8">Größe &amp; Maß</h1><p data-d="9">y</p><script>1<2</script></body>`);
  expect(assignIds(a)).toBe(a);
  expect(stripIds(a)).toBe(`<body><p>x</p><h1>Größe &amp; Maß</h1><p>y</p><script>1<2</script></body>`);
  expect(assignIds(`<body><p data-d='x"'>a</p><p data-d="99999999999999999999">b</p></body>`)).toBe(`<body><p data-d="1">a</p><p data-d="2">b</p></body>`);
  expect(assignIds(page("<p>a</p>"))).toBe(page(`<p data-d="1">a</p>`));
});

test("Quelltext eines Elements", () => {
  const a = `<body><h1 data-d="8">Größe &amp; Maß</h1><div data-d="9"><img src="x" data-d="10"><p data-d="11">y</p></div></body>`;
  expect(elementSource(a, "8")).toBe(`<h1 data-d="8">Größe &amp; Maß</h1>`);
  expect(elementSource(a, "9")).toBe(`<div data-d="9"><img src="x" data-d="10"><p data-d="11">y</p></div>`);
  expect(elementSource(a, "10")).toBe(`<img src="x" data-d="10">`);
  expect(elementSource(a, "99")).toBeUndefined();
  expect(elementSource(a, `8"],[data-d="9`)).toBeUndefined();
});

test("anlegen, schreiben, Fassungen, zurückholen", async () => {
  const { store } = await setup();
  const meta = await store.create(input);
  expect(meta).toMatchObject({ name: "mein-kreis", title: "Mein Kreis", kind: "webseite", purpose: "Einladen" });
  expect((await store.create(input)).name).toBe("mein-kreis-2");
  expect(await store.read("mein-kreis")).toBe("");
  expect(await store.saveVersion("mein-kreis")).toBe(0);
  await store.write("mein-kreis", page("<p>eins</p>"));
  expect(await store.saveVersion("mein-kreis")).toBe(1);
  expect(await store.saveVersion("mein-kreis")).toBe(1);
  await store.write("mein-kreis", page("<p>zwei</p>"));
  expect(await store.saveVersion("mein-kreis")).toBe(2);
  expect(await store.restore("mein-kreis", 1)).toBe(3);
  expect(await store.read("mein-kreis")).toContain("eins");
  expect(await store.read("mein-kreis", 2)).toContain("zwei");
  await expect(store.read("mein-kreis", 9)).rejects.toThrow("Fassung nicht gefunden.");
  const list = await store.list();
  expect(list.map((d) => [d.name, d.versions])).toEqual([["mein-kreis", 3], ["mein-kreis-2", 0]]);
});

test("Handarbeit vor dem Zurückholen wird erst gesichert", async () => {
  const { store } = await setup();
  await store.create(input);
  await store.write("mein-kreis", page("<p>eins</p>"));
  await store.saveVersion("mein-kreis");
  await store.write("mein-kreis", page("<p>von Hand</p>"));
  expect(await store.restore("mein-kreis", 1)).toBe(3);
  expect(await store.read("mein-kreis", 2)).toContain("von Hand");
});

test("nichts außerhalb von design/", async () => {
  const { cwd, store } = await setup();
  const outside = await tempDir();
  await Bun.write(join(outside, "entwurf.html"), "geheim");
  await Bun.write(join(outside, "design.json"), JSON.stringify({ name: "raus", title: "x", kind: "webseite", purpose: "", createdAt: "2026-01-01" }));
  await mkdir(join(cwd, "design"));
  await symlink(outside, join(cwd, "design", "raus"), "junction");
  for (const name of ["../geheim", "raus", "", "a/b", "A", "fehlt"]) {
    await expect(store.read(name)).rejects.toThrow("Entwurf nicht gefunden.");
    await expect(store.write(name, page("x"))).rejects.toThrow("Entwurf nicht gefunden.");
  }
  expect(await store.list()).toEqual([]);
  expect((await store.create({ ...input, title: "raus" })).name).toBe("raus-2");
  expect(await readdir(outside)).toHaveLength(2);
});
test("ist design/ selbst ein Link nach draußen, entsteht dort nichts", async () => {
  const { cwd, store } = await setup();
  const outside = await tempDir();
  await symlink(outside, join(cwd, "design"), "junction");
  await expect(store.create(input)).rejects.toThrow();
  expect(await readdir(outside)).toEqual([]);
});

test("Kennungen werden nie wiederverwendet, sonst zeigt eine Auswahl auf etwas anderes", async () => {
  const { store } = await setup();
  await store.create(input);
  await store.write("mein-kreis", page("<h1>a</h1><p>b</p>"));
  await store.write("mein-kreis", page(`<h1 data-d="1">a</h1>`));
  await store.write("mein-kreis", page(`<h1 data-d="1">a</h1><button>neu</button>`));
  expect(await store.read("mein-kreis")).toContain(`<button data-d="3">`);
});
test("was zwischen zwei Schreibvorgängen von Hand dazukam, bekommt eine Fassung", async () => {
  const { cwd, store } = await setup();
  await store.create(input);
  await store.write("mein-kreis", page("<p>eins</p>"));
  await store.saveVersion("mein-kreis");
  await Bun.write(join(cwd, "design", "mein-kreis", "entwurf.html"), page("<p>von Hand</p>"));
  await store.write("mein-kreis", page("<p>ganz neu</p>"));
  expect(await store.versions("mein-kreis")).toEqual([1, 2]);
  expect(await store.read("mein-kreis", 2)).toContain("von Hand");
});
test("zwei Programme am selben Ordner überschreiben sich keine Fassung", async () => {
  const { cwd, store } = await setup();
  await store.create(input);
  const other = createDesignStore(cwd);
  for (let i = 0; i < 5; i += 1) {
    await store.write("mein-kreis", page(`<p>${i}</p>`));
    await Promise.all([store.saveVersion("mein-kreis"), other.saveVersion("mein-kreis"), store.write("mein-kreis", page(`<p>${i} später</p>`)).then(() => other.saveVersion("mein-kreis"))]);
  }
  const all = (await Promise.all((await store.versions("mein-kreis")).map((v) => store.read("mein-kreis", v)))).join();
  for (let i = 0; i < 5; i += 1) expect(all).toContain(`>${i} später<`);
});

test("Canvas: Größe gehört dazu und wird geprüft, alte Entwürfe bleiben lesbar", async () => {
  const { cwd, store } = await setup();
  const size = { width: 1080, height: 1350 };
  const { name } = await store.create({ title: "Plakat", kind: "canvas", purpose: "", size });
  expect(await store.meta(name)).toMatchObject({ kind: "canvas", size });
  for (const bad of [undefined, { width: 63, height: 100 }, { width: 100, height: 4001 }, { width: 100.5, height: 100 }]) await expect(store.create({ title: "x", kind: "canvas", purpose: "", size: bad })).rejects.toThrow("Größe");
  await store.write(name, blankCanvas("Tom & <b>", size));
  expect(await store.read(name)).toMatch(/<title>Tom &amp; &lt;b&gt;<\/title>[\s\S]*<main data-flaeche style="position:relative;width:1080px;height:1350px;[^"]*" data-d="1">\s*<\/main>/);
  await store.create(input);
  expect((await store.meta("mein-kreis"))).not.toHaveProperty("size");
  // Unbekannte Art oder fehlende Größe: erscheint nicht in der Liste
  await Bun.write(join(cwd, "design", "plakat", "design.json"), JSON.stringify({ title: "Plakat", kind: "canvas" }));
  expect((await store.list()).map((d) => d.name)).toEqual(["mein-kreis"]);
});

test("eine Datei aus einem Editor: BOM stört nicht, neue Elemente sind gleich wählbar", async () => {
  const { cwd, store } = await setup();
  const { name } = await store.create(input);
  await Bun.write(join(cwd, "design", name, "entwurf.html"), `\ufeff<!doctype html><html><body><p data-d="1">Hallo <b>Welt</b> da</p></body></html>`);
  const html = await store.read(name);
  expect(html.startsWith("<!doctype")).toBe(true);
  expect(html).toContain(`<b data-d="2">Welt</b>`);
  expect(applyOp(html, { op: "text", id: "1", part: 1, was: "da", text: "dort" })).toContain(`Hallo <b data-d="2">Welt</b> dort</p>`);
});
