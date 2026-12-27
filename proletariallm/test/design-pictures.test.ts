import { expect, test } from "bun:test";
import { join } from "node:path";
import { applyOp, checkDesign, createDesignStore, designSystemPrompt, parseOp } from "@/core/design";
import { findBrowser } from "@/runtime/documents/render";
import { tempDir } from "./helpers";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64");
const page = (body: string) => `<!doctype html><html lang="de"><head><title>T</title></head><body>${body}</body></html>`;
const setup = async () => {
  const cwd = await tempDir();
  const store = createDesignStore(cwd);
  const { name } = await store.create({ title: "Kreis", kind: "webseite", purpose: "x" });
  return { cwd, store, name };
};
const SRC = "bilder/0123456789abcdef.png";

test("Bilder liegen neben dem Entwurf, gleiche nur einmal, und werden erst zum Ansehen eingebettet", async () => {
  const { cwd, store, name } = await setup();
  const src = await store.savePicture(name, PNG, "png");
  expect(src).toMatch(/^bilder\/[0-9a-f]{16}\.png$/);
  expect(await store.savePicture(name, PNG, "png")).toBe(src);
  expect(await Bun.file(join(cwd, "design", name, src)).exists()).toBe(true);
  const html = page(`<img src="${src}"><p style="background:url(${src})">a</p><svg><image href='${src}'/></svg>`);
  const shown = await store.inline(name, html);
  expect(shown.match(/data:image\/png;base64,iVBOR/g)).toHaveLength(3);
  expect(shown).not.toContain("bilder/");
  expect(await store.pictures(name)).toEqual([{ src, width: 1, height: 1 }]);
});

test("nichts von außerhalb des Entwurfs wird eingebettet", async () => {
  const { cwd, store, name } = await setup();
  const other = await store.create({ title: "Anderer", kind: "webseite", purpose: "x" });
  const foreign = await store.savePicture(other.name, PNG, "png");
  await Bun.write(join(cwd, "design", name, "bilder", "geheim.png"), "x");
  for (const src of [foreign, `../${other.name}/${foreign}`, "bilder/../design.json", "bilder/geheim.png", `x/${foreign}`, `http://x/${foreign}`]) {
    const html = page(`<img src="${src}">`);
    expect(await store.inline(name, html)).toBe(html);
  }
});

test("zusammen höchstens 20 MB", async () => {
  const { store, name } = await setup();
  await store.savePicture(name, new Uint8Array(15_000_000), "png");
  await expect(store.savePicture(name, new Uint8Array(6_000_000), "png")).rejects.toThrow("20 MB");
});

test("Einfügen: ersetzt ein Bild, sonst dahinter, ohne Auswahl ans Ende; aus dem Rahmen nie", () => {
  const op = (html: string, at?: string) => applyOp(html, { op: "picture", src: SRC, width: 800, height: 400, at });
  const img = `<img src="${SRC}" alt="" style="display:block;max-width:100%;height:auto">`;
  expect(op(page(`<main data-d="1"><p data-d="2">a</p></main><footer data-d="3">f</footer>`), "2")).toContain(`<p data-d="2">a</p>${img}</main>`);
  expect(op(page(`<main data-d="1"><p data-d="2">a</p></main><footer data-d="3">f</footer>`))).toContain(`<p data-d="2">a</p>${img}</main>`);
  expect(op(page(`<p data-d="2">a</p>`))).toContain(`${img}</body>`);
  expect(op(page(`<ul data-d="1"><li data-d="2">a</li></ul>`), "2")).toContain(`a${img}</li>`);
  expect(op(page(`<div data-d="1"><svg data-d="2"><path data-d="3"/></svg></div>`), "3")).toContain(`</svg>${img}</div>`);
  const swapped = op(page(`<img data-d="4" src="data:x" srcset="y 2x" alt="Garten" style="width:90px">`), "4");
  expect(swapped).toContain(`src="${SRC}"`);
  expect(swapped).toContain(`alt="Garten"`);
  expect(swapped).not.toContain("srcset");
  const canvas = op(page(`<main data-flaeche data-d="1" style="width:1000px;height:1000px"><p data-d="2">a</p></main>`), "2");
  expect(canvas).toContain(`style="position:absolute;left:250px;top:375px;width:500px;height:250px"></main>`);
  expect(() => op(page(`<section data-ansicht="a" data-d="1">a</section>`))).toThrow("Klick erst");
  expect(op(page(`<section data-ansicht="a" data-d="1">a</section>`), "1")).toContain(`a${img}</section>`);
  expect(() => op(page(`<svg data-logo data-d="1" viewBox="0 0 100 100"></svg>`))).toThrow("Logo");
  expect(parseOp({ op: "picture", src: SRC, width: 1, height: 1 })).toBeUndefined();
});

test("Bildbeschreibung lässt sich ändern", () => {
  const html = page(`<img data-d="1" src="${SRC}" alt="">`);
  expect(applyOp(html, parseOp({ op: "alt", id: "1", text: `Der "Garten" & mehr` })!)).toContain(`alt="Der &quot;Garten&quot; &amp; mehr"`);
  expect(() => applyOp(page(`<p data-d="1">a</p>`), { op: "alt", id: "1", text: "x" })).toThrow("Bild");
  expect(parseOp({ op: "alt", id: "1", text: "x".repeat(501) })).toBeUndefined();
});

test("das Modell kennt die Namen, und nur wenn es welche gibt", () => {
  expect(designSystemPrompt("webseite", "27.12.2026", undefined, [{ src: SRC, width: 800, height: 400 }])).toContain(`${SRC} (800 × 400)`);
  expect(designSystemPrompt("webseite", "27.12.2026", undefined, [])).toBe(designSystemPrompt("webseite", "27.12.2026"));
});
test.skipIf(!findBrowser())("ein fehlendes Bild wird gemeldet", async () => {
  expect((await checkDesign(page(`<img src="${SRC}" alt="x">`), "webseite")).map((f) => f.text).join()).toContain(SRC);
}, 20_000);
test("auch ./bilder/ wird eingebettet, der Name im Fließtext nicht", async () => {
  const { store, name } = await setup();
  const src = await store.savePicture(name, PNG, "png");
  const shown = await store.inline(name, page(`<!-- it's ${src} --><img alt="a > b" src="./${src}"><p>Datei ${src}</p><style>p{background:url(${src})}</style>`));
  expect(shown.match(/data:image/g)).toHaveLength(2);
  expect(shown).toContain(`<p>Datei ${src}</p>`);
  expect(shown).toContain(`src="data:image`);
});
