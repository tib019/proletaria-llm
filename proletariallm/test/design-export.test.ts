import { expect, test } from "bun:test";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import { createDesignStore, designPdf, designSystemPrompt, designSystemPrompt, designTools, exportFormats, logoBox, logoIco, logoPng, logoSvg } from "@/core/design";
import { findBrowser } from "@/runtime/documents/render";
import { ctx, tempDir } from "./helpers";

const page = (body: string, head = "") => `<!doctype html><html lang="de"><head><title>T</title>${head}</head><body>${body}</body></html>`;
const logo = (inner: string, extra = "") => page(`<svg data-logo data-d="1" viewBox="0 0 400 200" ${extra}>${inner}</svg>`);
const pages = (pdf: Buffer) => (pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;

test("Maße des Logos: genau eines, bei null beginnend, sinnvoll groß", () => {
  expect(logoBox(logo(""))).toEqual({ width: 400, height: 200 });
  for (const bad of [page("<svg viewBox='0 0 400 200'></svg>"), logo("") + logo(""), page(`<svg data-logo></svg>`), page(`<svg data-logo viewBox="5 0 400 200"></svg>`), page(`<svg data-logo viewBox="0 0 10 200"></svg>`), page(`<svg data-logo viewBox="0 0 400 2001"></svg>`)]) expect(logoBox(bad)).toBeUndefined();
  expect(exportFormats("logo")).toEqual(["svg", "png", "ico"]);
  expect(exportFormats("webseite")).toEqual(["html", "png", "pdf"]);
});

test("Logo: Regeln, und ohne brauchbares SVG wird nichts geschrieben", async () => {
  const cwd = await tempDir();
  const store = createDesignStore(cwd);
  const { name } = await store.create({ title: "Kreis", kind: "logo", purpose: "x" });
  expect(await store.meta(name)).toMatchObject({ kind: "logo" });
  const prompt = designSystemPrompt("logo", "27.12.2026");
  for (const text of ["data-logo", "32 px", "drei Farben"]) expect(prompt).toContain(text);
  for (const text of ["Ab 390 px", "14, 16, 20", "Bedienflächen"]) expect(prompt).not.toContain(text);
  const tools = new Map(designTools(store, name, { kind: "logo" }).map((t) => [t.name, t]));
  const write = (html: string) => tools.get("design_write")!.execute({ html }, ctx(cwd));
  expect(await write(page("<svg viewBox='0 0 9 9'></svg>"))).toMatchObject({ status: "failed", content: expect.stringContaining("data-logo") });
  expect((await write(logo("<circle r='9'/>"))).status).toBe("completed");
});

test.skipIf(!findBrowser())("SVG: gültig, ohne Skripte und ohne Wege nach draußen", async () => {
  const svg = await logoSvg(logo(`<script>x()</script><g onclick="x()"><path d="M0 0" fill="url(#v)"><use href="#a"/><use xlink:href="https://example.org/a.svg#b"/><image href="https://example.org/a.png"/>
    <rect style="fill:url(https://example.org/x)" width="9" height="9"/><rect style="fill:u\\72l(//x)" /><a href="java&#115;cript:x()"><animate attributeName="href" to="javascript:x()"/><text>A &amp; B&nbsp;C</text></a><foreignObject><p>x</p></foreignObject></g><style>@import "https://example.org/x.css"</style>`, `onload="x()"`));
  for (const bad of ["script", "onload", "onclick", "example.org", "foreignObject", "data-d", "data-logo", "@import", "72l", "animate"]) expect(svg).not.toContain(bad);
  for (const good of [`xmlns="http://www.w3.org/2000/svg"`, `viewBox="0 0 400 200"`, `width="400"`, `href="#a"`, "url(#v)", "A &amp; B"]) expect(svg).toContain(good);
  expect(svg).toMatch(/<path[^>]*>.*<\/path>|<path[^>]*\/>/s);
  await expect(logoSvg(page("<p>x</p>"))).rejects.toThrow("kein Logo");
}, 30_000);

test.skipIf(!findBrowser())("PNG durchsichtig in genauer Größe, ICO mit vier Bildern", async () => {
  const html = logo(`<rect x="0" y="0" width="400" height="200" fill="#b3261e"/>`);
  const [png, ico] = await Promise.all([logoPng(html, 1024), logoIco(html)]);
  expect([png.readUInt32BE(16), png.readUInt32BE(20), png[25]]).toEqual([1024, 1024, 6]);
  // Erster Bildpunkt oben links: Dort ist Luft, also Deckkraft 0
  const parts: Buffer[] = [];
  for (let at = 8; at < png.length; at += 12 + png.readUInt32BE(at)) if (png.toString("latin1", at + 4, at + 8) === "IDAT") parts.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)));
  expect([...inflateSync(Buffer.concat(parts)).subarray(1, 5)]).toEqual([0, 0, 0, 0]);
  expect([...ico.subarray(0, 6)]).toEqual([0, 0, 1, 0, 4, 0]);
  for (const [i, size] of [16, 32, 48, 256].entries()) {
    const at = 6 + 16 * i;
    const start = ico.readUInt32LE(at + 12);
    expect(ico[at]).toBe(size % 256);
    expect(ico.subarray(start, start + 4).toString("latin1")).toBe("\x89PNG");
    expect(ico.readUInt32BE(start + 16)).toBe(size);
  }
}, 30_000);

test.skipIf(!findBrowser())("PDF: App je Ansicht eine Seite, Canvas genau eine, Webseite mit Umbruch", async () => {
  const app = page(`<nav style="position:fixed;bottom:0">N</nav>${["a", "b", "c"].map((v, i) => `<section data-ansicht="${v}" ${i ? "hidden" : ""} style="height:${900 + i * 300}px">${v}</section>`).join("")}`);
  const canvas = page(`<main data-flaeche style="position:relative;width:1080px;height:1350px;overflow:hidden;background:#eee">x</main>`, "<style>body{margin:0}</style>");
  const [a, c, w] = await Promise.all([designPdf(app, "app"), designPdf(canvas, "canvas", { width: 1080, height: 1350 }), designPdf(page(`<div style="height:3000px">x</div>`), "webseite")]);
  expect([pages(a), pages(c), pages(w)]).toEqual([3, 1, 3]);
}, 30_000);

test.skipIf(!findBrowser())("SVG: auch als XML gelesen bleibt nichts Fremdes übrig", async () => {
  const svg = await logoSvg(logo(`<!-- a -- b --><x:script xmlns:x="http://www.w3.org/2000/svg">x()</x:script><h:script xmlns:h="http://www.w3.org/1999/xhtml">x()</h:script><x:foreignObject xmlns:x="http://www.w3.org/2000/svg"><h:iframe srcdoc="x"/></x:foreignObject>
    <g inkscape:label="Ebene" xml:base="http://x.invalid/" class="a" fill="#b3261e"><rect width="9" height="9" style="fill:image-set('http://x.invalid/a' 1x);opacity:.5"/><rect id="b" fill="url( '#v' )" width="9" height="9"/></g>
    <x:style xmlns:x="http://www.w3.org/2000/svg">@import "http://x.invalid"</x:style><defs><linearGradient id="v"><stop offset="0" stop-color="#ffffff"/></linearGradient></defs><use xlink:href="#b"/><text>A\u0001B</text>`));
  for (const bad of ["script", "iframe", "foreignObject", "x.invalid", "inkscape", "xml:base", "<!--", "@import", "\u0001"]) expect(svg).not.toContain(bad);
  for (const good of ["linearGradient", `href="#b"`, "url( '#v' )", `fill="#b3261e"`, "AB"]) expect(svg).toContain(good);
}, 20_000);
test("ein Logo mit <style> wird abgelehnt, sonst fehlten im SVG die Farben", async () => {
  const cwd = await tempDir();
  const store = createDesignStore(cwd);
  const { name } = await store.create({ title: "K", kind: "logo", purpose: "x" });
  const write = designTools(store, name, { kind: "logo" }).find((t) => t.name === "design_write")!;
  expect((await write.execute({ html: logo("<style>circle{fill:red}</style><circle r='9'/>") }, ctx(cwd))).content).toContain("<style>");
});

test("Logo: fehlt ein Wort des Namens als Schrift, erfährt es das Modell; beim Monogramm nicht", async () => {
  const cwd = await tempDir();
  const store = createDesignStore(cwd);
  const run = async (inner: string, words?: string) => {
    const { name } = await store.create({ title: "Lesekreis Harburg", kind: "logo", purpose: "x" });
    return String((await designTools(store, name, { kind: "logo", words }).find((t) => t.name === "design_write")!.execute({ html: logo(inner) }, ctx(cwd))).content);
  };
  expect(await run("<text>Lesk  reis</text><text>HARBURG</text>", "Lesekreis Harburg")).toContain("„Lesekreis“ steht nicht");
  expect(await run("<text>Lese<tspan>kreis</tspan></text><text>HAR</text><text>BURG</text>", "Lesekreis Harburg")).not.toContain("steht nicht");
  expect(await run("<text>LH</text>")).not.toContain("steht nicht");
  expect(designSystemPrompt("logo", "27.12.2026")).not.toContain("CSS in einem <style>");
}, 20_000);
