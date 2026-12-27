import { expect, test } from "bun:test";
import { checkDesign, screenshotForModel, type DesignKind } from "@/core/design";
import { findBrowser } from "@/runtime/documents/render";

const page = (body: string, css = "") => `<!doctype html><html lang="de"><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>T</title><style>body{margin:0;font:16px sans-serif}${css}</style></head><body>${body}</body></html>`;
const kinds = async (html: string, kind: DesignKind = "webseite") => (await checkDesign(html, kind)).map((f) => f.kind);
const say = async (html: string, kind: DesignKind = "webseite") => (await checkDesign(html, kind)).map((f) => f.text).join("\n");

test.skipIf(!findBrowser())("eine ordentliche Seite hat keine Befunde", async () => {
  const good = page(`<header style="position:sticky;top:0;background:#fff"><a href="#a">Start</a></header><main><h1>Lesekreis</h1><p>Wir lesen <b>gemeinsam</b> jeden Montag.</p><div style="overflow-x:auto"><table style="width:900px"><tr><td>Mo</td><td>Di</td></tr></table></div>
    <a href="#b" style="display:inline-block;background:oklch(0.45 0.2 27);color:#fff;padding:12px">Mitmachen</a><p style="background:linear-gradient(#fff,#000);color:#888">Verlauf</p><span style="position:absolute;width:1px;height:1px;overflow:hidden">Zum Inhalt</span></main>`);
  expect(await checkDesign(good, "webseite")).toEqual([]);
}, 20_000);

test.skipIf(!findBrowser())("je Fehler ein Befund, der das Element nennt", async () => {
  const [wide, pale, twice, over, sibling] = await Promise.all([
    say(page(`<main><div id="kasten" style="width:600px"><p>Viel zu breit</p></div></main>`)),
    say(page(`<p style="color:#999">Hellgrau auf Weiß</p><p style="color:#999">Noch einer</p><h1 style="color:#888;font-size:40px">Groß darf mehr</h1><button disabled style="color:#bbb;background:#fff">Aus</button>`)),
    say(page(`<p id="a">x</p><p id="a">y</p>`)),
    say(page(`<div style="position:relative;height:90px"><p style="position:absolute;top:0;margin:0">Oben steht das</p><p style="position:absolute;top:6px;margin:0">Unten steht dies</p></div>`)),
    // Weiß auf einer Farbfläche, die nur darunter liegt und kein Elternteil ist
    say(page(`<div style="position:absolute;left:0;top:0;width:300px;height:100px;background:#7a1a14"></div><p style="position:absolute;left:10px;top:10px;margin:0;color:#fff">Weiß auf Rot</p>`))
  ]);
  expect(wide).toContain("390");
  expect(wide.split("\n")).toHaveLength(1);
  expect(wide).toContain("Viel zu breit");
  expect(pale).toMatch(/Hellgrau auf Weiß.*4,5/);
  expect(pale.split("\n")).toHaveLength(1);
  expect(twice).toContain(`id="a"`);
  expect(over).toContain("„Oben steht das“ und „Unten steht dies“");
  expect(sibling).toBe("");
}, 30_000);

test.skipIf(!findBrowser())("App: auch verborgene Ansichten werden gemessen, Logo: nur der Rand", async () => {
  const app = page(`<section data-ansicht="start"><p>gut</p></section><section data-ansicht="liste" hidden><p style="color:#aaa">blass</p></section>`);
  expect(await say(app, "app")).toMatch(/liste.*blass/);
  const logo = (x: number) => page(`<svg data-logo viewBox="0 0 400 200"><text x="${x}" y="135" font-size="110" fill="#ddd">Kreis</text></svg>`);
  expect(await kinds(logo(70), "logo")).toEqual([]);
  expect(await kinds(logo(250), "logo")).toEqual(["rand"]);
}, 30_000);

test.skipIf(!findBrowser())("das Bild für das Modell bleibt klein", async () => {
  const app = page(`<section data-ansicht="a">a</section><section data-ansicht="b" hidden>b</section>`);
  const shots = await Promise.all([screenshotForModel(page(`<div style="height:5000px">x</div>`), "webseite"), screenshotForModel(app, "app"), screenshotForModel(page(`<main data-flaeche style="width:1920px;height:1080px">x</main>`), "canvas", { width: 1920, height: 1080 }), screenshotForModel(page(`<svg data-logo viewBox="0 0 400 200"></svg>`), "logo")]);
  const sizes = shots.map((png) => [png.readUInt32BE(16), png.readUInt32BE(20)]);
  for (const side of sizes.flat()) expect(side).toBeLessThanOrEqual(1280);
  // beide Ansichten nebeneinander
  expect(sizes[1][0]).toBeGreaterThan(780);
  expect(sizes[2]).toEqual([1280, 720]);
}, 30_000);

test.skipIf(!findBrowser())("nichts zu melden bei engen Überschriften, Grund aus ::before, dunklem Schema und verstecktem Menü", async () => {
  const canvas = page(`<main data-flaeche style="position:relative;width:1080px;height:1080px;overflow:hidden"><p style="position:absolute;margin:0;left:50px;top:50px;font:700 120px/120px sans-serif">SOMMER</p><p style="position:absolute;margin:0;left:50px;top:165px;font:700 120px/120px sans-serif">FEST</p></main>`);
  const all = await Promise.all([
    checkDesign(page(`<h1 style="font-size:56px;line-height:1;margin:0">Lesekreis</h1><p style="margin:4px 0 0;font-size:56px;line-height:1">Montag</p>`), "webseite"),
    checkDesign(page(`<header>Weiß auf Blau</header>`, "header{position:relative;color:#fff;z-index:0}header::before{content:'';position:absolute;inset:0;background:#0b2545;z-index:-1}"), "webseite"),
    checkDesign(page(`<p>Hell auf Dunkel</p>`, ":root{color-scheme:dark}"), "webseite"),
    checkDesign(page(`<nav style="position:absolute;left:400px;width:200px">Menü</nav><p>x</p>`, "body{overflow-x:hidden}"), "webseite"),
    checkDesign(canvas, "canvas", { width: 1080, height: 1080 }),
    checkDesign(page(`<svg data-logo viewBox="0 0 512 512"><text x="256" y="410" text-anchor="middle" font-size="420" font-weight="800" font-family="sans-serif">K</text></svg>`), "logo")
  ]);
  expect(all.flat()).toEqual([]);
}, 30_000);
test.skipIf(!findBrowser())("ein Entwurf, der den Browser aufhält, hält weder Anhalten noch den Lauf auf", async () => {
  const stuck = page(`<p>x</p><script>while(true){}</script>`);
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 1000);
  const start = Date.now();
  await expect(checkDesign(stuck, "webseite", undefined, stop.signal)).rejects.toThrow();
  expect(Date.now() - start).toBeLessThan(4000);
}, 20_000);
test.skipIf(!findBrowser())("Logo: Form über Buchstaben und schiefer Sitz fallen auf, ein sauberes Zeichen nicht", async () => {
  const logo = (inner: string, box = "1200 400") => checkDesign(page(`<svg data-logo viewBox="0 0 ${box}">${inner}</svg>`), "logo");
  const word = `<text x="600" y="250" text-anchor="middle" font-family="Georgia,serif" font-size="180" font-weight="700">Leskreis</text>`;
  const [covered, aside, off, small, good] = await Promise.all([
    logo(`${word}<path d="M540 100 h90 v170 h-90z"/>`), logo(`${word}<rect x="300" y="290" width="600" height="20"/>`),
    logo(`<rect x="72" y="76" width="288" height="360"/>`, "512 512"), logo(`<circle cx="256" cy="256" r="60"/>`, "512 512"),
    logo(`<rect x="32" y="32" width="448" height="448" rx="96" fill="#1f3b73"/><text x="256" y="352" font-size="256" font-weight="700" font-family="Georgia,serif" text-anchor="middle" fill="#fff">LH</text>`, "512 512")
  ]);
  expect(covered.map(({ text }) => text).join()).toContain("verdeckt");
  expect(aside).toEqual([]);
  expect(off.map(({ text }) => text).join()).toContain("nicht mittig");
  expect(small.map(({ text }) => text).join()).toContain("zu klein");
  expect(good).toEqual([]);
}, 20_000);
test.skipIf(!findBrowser())("Logo: Buchstaben aufeinander fallen auf, verschränkte nicht; der Weg zur Mitte steht dabei", async () => {
  const logo = (inner: string) => checkDesign(page(`<svg data-logo viewBox="0 0 512 512" style="width:300px">${inner}</svg>`), "logo");
  const letter = (x: number, char: string) => `<text x="${x}" y="350" text-anchor="middle" font-family="Georgia,serif" font-size="280" font-weight="700">${char}</text>`;
  const [stacked, linked, off] = await Promise.all([logo(letter(256, "L") + letter(256, "H")), logo(letter(150, "L") + letter(340, "H")), logo(`<rect x="40" y="86" width="340" height="340"/>`)]);
  expect(stacked.map(({ text }) => text).join()).toContain("„L“ und „H“ liegen aufeinander");
  expect(linked).toEqual([]);
  expect(off.map(({ text }) => text).join()).toContain(`translate(46 0)`);
}, 20_000);
