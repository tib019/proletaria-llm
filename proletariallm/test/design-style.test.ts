import { expect, test } from "bun:test";
import { join } from "node:path";
import { createDesignStore, designSystemPrompt, designTools, parseStyle, styleBlock, styleFrom, withStyle, type DesignStyle } from "@/core/design";
import { findBrowser } from "@/runtime/documents/render";
import { ctx, tempDir } from "./helpers";

const style: DesignStyle = { colors: { grund: "#fffdf8", flaeche: "#f0e9dc", text: "#201a14", akzent: "#7a1a14" }, fonts: { titel: "serif", text: "system" }, radius: 12 };
const page = (body: string, head = "") => `<!doctype html><html lang="de"><head><title>T</title>${head}</head><body>${body}</body></html>`;

test("nur gültige Angaben werden zum Stil", () => {
  expect(parseStyle({ ...style, fremd: 1 })).toEqual(style);
  expect(parseStyle({ ...style, logo: "kreis" })).toEqual({ ...style, logo: "kreis" });
  for (const bad of [null, {}, { ...style, colors: { ...style.colors, akzent: "red;}" } }, { ...style, colors: { grund: "#ffffff" } }, { ...style, fonts: { titel: "Comic Sans", text: "system" } }, { ...style, radius: 65 }, { ...style, radius: 1.5 }, { ...style, logo: "../x" }]) expect(parseStyle(bad)).toBeUndefined();
});

test("Ablage: unlesbar gilt als nicht vorhanden und bleibt liegen", async () => {
  const cwd = await tempDir();
  const store = createDesignStore(cwd);
  expect(await store.style()).toBeUndefined();
  await store.setStyle(style);
  expect(await store.style()).toEqual(style);
  const file = join(cwd, "design", "stil.json");
  await Bun.write(file, "{kaputt");
  expect(await store.style()).toBeUndefined();
  expect(await Bun.file(file).text()).toBe("{kaputt");
  await store.setStyle(null);
  expect(await Bun.file(file).exists()).toBe(false);
  expect(await store.list()).toEqual([]);
});

test("der Block steht genau einmal vorn im Kopf, auch wenn das Modell einen eigenen mitbringt", () => {
  const block = styleBlock(style);
  for (const text of ["--grund:#fffdf8", "--akzent:#7a1a14", "--ecken:12px", "Georgia"]) expect(block).toContain(text);
  const html = withStyle(page("x", `<style>a{}</style><style data-stil>:root{--grund:red}</style>`), style);
  expect(html).toBe(page("x", "<style>a{}</style>").replace("<head>", `<head>${block}`));
  expect(withStyle(html, style)).toBe(html);
  expect(withStyle("<html><body>x</body></html>", style)).toBe(`<html>${block}<body>x</body></html>`);
});

test("neue Entwürfe tragen den Stil, den sie beim Anlegen bekamen; Logos nur die Farben", async () => {
  const cwd = await tempDir();
  const store = createDesignStore(cwd);
  const make = async (kind: "webseite" | "logo", own?: DesignStyle) => {
    const { name } = await store.create({ title: "Kreis", kind, purpose: "x", style: own });
    const meta = await store.meta(name);
    const write = designTools(store, name, { style: meta.style, kind: kind === "logo" ? kind : undefined }).find((t) => t.name === "design_write")!;
    const html = kind === "logo" ? page(`<svg data-logo viewBox="0 0 100 100"></svg>`) : page("<p>x</p>");
    expect((await write.execute({ html }, ctx(cwd))).status).toBe("completed");
    return { meta, html: await store.read(name) };
  };
  expect((await make("webseite", style)).html).toContain("data-stil");
  expect((await make("webseite")).html).not.toContain("data-stil");
  const logo = await make("logo", style);
  expect(logo.meta.style).toEqual(style);
  expect(logo.html).not.toContain("data-stil");
  const plain = designSystemPrompt("webseite", "27.12.2026");
  expect(plain).not.toContain("--akzent");
  expect(designSystemPrompt("webseite", "27.12.2026", undefined, [], style)).toContain("--akzent");
  const forLogo = designSystemPrompt("logo", "27.12.2026", undefined, [], style);
  expect(forLogo).toContain("#7a1a14");
  expect(forLogo).not.toContain("--akzent");
  expect(designSystemPrompt("webseite", "27.12.2026", undefined, [{ src: "bilder/0123456789abcdef.svg" }], { ...style, logo: "kreis" })).toMatch(/0123456789abcdef\.svg.*Logo/);
});

test.skipIf(!findBrowser())("aus einem fertigen Entwurf: Farben, Schriften und Ecken", async () => {
  const html = page(`<header>Kopf</header><h1>Titel</h1><p>Ein längerer Absatz mit viel Text zum Lesen.</p><section>Karte mit etwas Inhalt</section><a href="#a">Link</a><button>Mitmachen</button>`,
    `<style>body{margin:0;min-height:800px;background:#fffdf8;color:#201a14;font:16px system-ui}h1{font-family:Georgia,serif}section{height:200px;background:#f0e9dc}button{background:oklch(0.387 0.127 28);color:#fff;border:0;border-radius:12px;padding:12px 20px}</style>`);
  const found = await styleFrom(html, "webseite");
  expect(found).toMatchObject({ colors: { grund: "#fffdf8", flaeche: "#f0e9dc", text: "#201a14" }, fonts: { titel: "serif", text: "system" }, radius: 12 });
  expect(found.colors.akzent).toMatch(/^#7[0-9a-f]1/);
  const logo = await styleFrom(page(`<svg data-logo viewBox="0 0 400 200"><circle cx="100" cy="100" r="90" fill="#7a1a14"/><text x="200" y="100" fill="#201a14">K</text><rect x="90" y="90" width="9" height="9" fill="#ffffff"/></svg>`), "logo");
  expect(logo.colors).toMatchObject({ akzent: "#7a1a14", text: "#201a14", grund: "#ffffff" });
}, 20_000);
test("schreibt das Modell sein ganzes CSS in den Stilblock, bleiben die Regeln, nur die Werte des Stils nicht", () => {
  const own = `<style data-stil>\n:root {\n  --grund: red;\n  --schrift-titel: "Comic Sans", serif;\n  --abstand: 8px;\n}\nh1{color:var(--akzent)}\n</style>`;
  const html = withStyle(page("x", own), style);
  expect(html.match(/data-stil/g)).toHaveLength(1);
  for (const kept of ["h1{color:var(--akzent)}", "--abstand: 8px"]) expect(html).toContain(kept);
  for (const gone of ["--grund: red", "Comic Sans"]) expect(html).not.toContain(gone);
  expect(withStyle(html, style)).toBe(html);
});
test.skipIf(!findBrowser())("Stil aus einem Logo: eine Linie ohne Fläche zählt nicht als Schwarz, eine reine Umrisszeichnung mit ihrer Linie", async () => {
  const { colors } = await styleFrom(page(`<svg data-logo viewBox="0 0 400 200"><path d="M20 190 H300" stroke="#b5541c" stroke-width="6"/><text x="20" y="120" font-size="90" fill="#1f2a3a">Kreis</text><rect x="20" y="150" width="300" height="20" fill="#1e4d3b"/></svg>`), "logo");
  expect(colors).toMatchObject({ text: "#1f2a3a", akzent: "#1e4d3b" });
  expect((await styleFrom(page(`<svg data-logo viewBox="0 0 200 200"><circle cx="100" cy="100" r="80" fill="none" stroke="#b5541c" stroke-width="12"/></svg>`), "logo")).colors.akzent).toBe("#b5541c");
}, 20_000);
