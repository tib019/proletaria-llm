import { afterAll, beforeAll, expect, test } from "bun:test";
import { buildPreview, openPage, type BrowserPage, type CanvasMessage, type CanvasOp } from "@/core/design";
import { findBrowser } from "@/runtime/documents/render";

const browser = findBrowser();
let current = "";
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response(current, { headers: { "content-type": "text/html; charset=utf-8" } }) });
let page: BrowserPage;
beforeAll(async () => { if (browser) page = await openPage(800, 600); });
afterAll(async () => { await page?.close(); server.stop(true); });

const quote = (text: string) => JSON.stringify(text).replace(/</g, "\\u003c");
/** Zeigt den Entwurf wie die Oberfläche: Nachrichten sammeln, nach „ready“ wiederherstellen */
async function show(body: string, { style = "", free = false, id = null as string | null, frame = "width:800px;height:600px" } = {}): Promise<void> {
  const html = buildPreview(`<!doctype html><html><head><style>body{margin:0}${style}</style></head><body>${body}</body></html>`, "bearbeiten", "abc");
  current = `<!doctype html><body style="margin:0"><iframe sandbox="allow-scripts" style="${frame};border:0;display:block"></iframe><script>
    window.post=[];const f=document.querySelector("iframe");
    addEventListener("message",(e)=>{post.push(e.data);if(e.data.event==="ready")f.contentWindow.postMessage({type:"restore",id:${JSON.stringify(id)},top:0,view:null,scale:1,free:${free}},"*")});
    f.srcdoc=${quote(html)};</script>`;
  await page.goto(server.url.href);
  for (let i = 0; i < 60 && !(await page.evaluate<boolean>(`post.some((m)=>m.event==="settled")`)); i += 1) await Bun.sleep(20);
  // Der Browser leitet die Maus erst nach dem ersten gezeichneten Bild in den Rahmen
  await page.evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))");
  await Bun.sleep(120);
}
const messages = async () => { await Bun.sleep(60); return page.evaluate<CanvasMessage[]>("post"); };
const ops = async (): Promise<CanvasOp[]> => (await messages()).flatMap((m) => (m.event === "op" ? [m.op] : []));
const doubleClick = async (x: number, y: number) => {
  for (const clickCount of [1, 2]) for (const type of ["mousePressed", "mouseReleased"]) await page.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount });
};
const row = (n: number) => `<li data-d="${n}" style="height:60px">Punkt ${n}</li>`;
const list = `<ul data-d="1" style="margin:0;padding:0;list-style:none">${row(2)}${row(3)}${row(4)}</ul>`;

test.skipIf(!browser)("Ziehen ordnet Geschwister um, in Spalte und Zeile", async () => {
  await show(list);
  await page.drag([100, 150], [100, 10]);
  expect(await ops()).toEqual([{ op: "move", id: "4", next: "2", side: "before" }]);
  // Der Rahmen hat schon umgestellt: 4, 2, 3
  await page.drag([100, 90], [100, 170]);
  expect((await ops())[1]).toEqual({ op: "move", id: "2", next: "3", side: "after" });
  // Zurück an den alten Platz und kleines Zittern sind kein Handgriff
  await page.drag([100, 90], [100, 70]);
  await page.drag([100, 90], [102, 91]);
  expect(await ops()).toHaveLength(2);
  await show(`<nav data-d="1" style="display:flex">${[2, 3, 4].map((n) => `<a data-d="${n}" href="#x" style="width:100px;height:50px">L${n}</a>`).join("")}</nav>`);
  await page.drag([250, 20], [20, 25]);
  expect(await ops()).toEqual([{ op: "move", id: "4", next: "2", side: "before" }]);
  // Nach dem Ziehen bleibt gewählt, was gezogen wurde
  expect((await messages()).findLast((m) => m.event === "select")).toMatchObject({ id: "4" });
}, 20_000);

test.skipIf(!browser)("Esc bricht das Ziehen ab, Loslassen außerhalb lässt nichts hängen", async () => {
  await show(list, { frame: "width:400px;height:300px" });
  await page.drag([100, 150], [100, 10], { release: false });
  await page.key("Escape");
  await page.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 100, y: 10, button: "left", clickCount: 1 });
  expect(await ops()).toEqual([]);
  await page.drag([100, 150], [700, 500]);
  const after = (await ops()).length;
  for (const y of [20, 80, 140]) await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 100, y, buttons: 0 });
  await page.click(100, 30);
  expect(await ops()).toHaveLength(after);
  expect((await messages()).findLast((m) => m.event === "select")).toMatchObject({ id: "2" });
}, 20_000);

test.skipIf(!browser)("Doppelklick ändert das Textstück unter dem Zeiger, mit Leerzeichen und Sonderzeichen", async () => {
  await show(`<p data-d="1" style="margin:0;font-size:30px">Komm <b data-d="2">bald</b> vorbei</p><button data-d="3" style="display:block;width:300px;height:60px"><svg data-d="4" width="9" height="9"></svg> Senden</button>`);
  await doubleClick(190, 20);
  await page.type("zu <b>uns</b> & Eva");
  await page.key("Enter");
  expect(await ops()).toEqual([{ op: "text", id: "1", part: 1, was: "vorbei", text: "zu <b>uns</b> & Eva" }]);
  await doubleClick(155, 65);
  await page.type("Los geht es");
  await page.click(500, 400);
  expect((await ops())[1]).toEqual({ op: "text", id: "3", part: 0, was: "Senden", text: "Los geht es" });
}, 20_000);

test.skipIf(!browser)("Esc verwirft Text, Strg+Z beim Tippen ist kein Handgriff, unverändert sendet nichts", async () => {
  await show(`<h1 data-d="1" style="margin:0">Hallo</h1>`, { id: "1" });
  await page.click(20, 20);
  await page.key("Enter");
  await page.type("Weg");
  await page.key("z", "ctrl");
  await page.key("Delete");
  await page.key("Escape");
  await page.key("Enter");
  await page.key("Enter");
  const sent = await messages();
  expect(sent.filter((m) => m.event === "op" || m.event === "step")).toEqual([]);
  await page.key("z", "ctrl");
  await page.key("z", "ctrl+shift");
  await page.key("y", "ctrl");
  expect((await messages()).filter((m) => m.event === "step")).toEqual(["undo", "redo", "redo"].map((direction) => ({ type: "canvas", event: "step", direction })) as never);
}, 20_000);

test.skipIf(!browser)("Tasten: verschieben, duplizieren, löschen", async () => {
  await show(list, { id: "3" });
  await page.click(100, 90);
  await page.key("ArrowUp", "alt");
  await page.key("ArrowDown", "alt");
  await page.key("d", "ctrl");
  await page.key("Delete");
  expect(await ops()).toEqual([{ op: "move", id: "3", next: "2", side: "before" }, { op: "move", id: "3", next: "2", side: "after" }, { op: "duplicate", id: "3" }, { op: "delete", id: "3" }]);
}, 20_000);

test.skipIf(!browser)("Griffe bleiben sichtbar, auch wenn der Entwurf alles versteckt; Inline hat keine", async () => {
  await show(`<p data-d="1" style="margin:0;width:200px;height:100px">Text mit <a data-d="2" href="#x">Link</a></p>`, { style: "div,span,i,html>*:last-child:not(body){display:none!important}*{pointer-events:auto!important}", id: "1" });
  await page.drag([200, 50], [260, 90]);
  expect(await ops()).toEqual([{ op: "style", id: "1", set: { width: 260 } }]);
  await page.click(75, 10);
  expect((await messages()).findLast((m) => m.event === "select")).toMatchObject({ id: "2", inspect: { sizable: false, parts: ["Link"] } });
}, 20_000);

test.skipIf(!browser)("Gewähltes meldet seine Werte, try ändert nur die Ansicht", async () => {
  await show(`<p data-d="1">vor</p><p data-d="2" style="margin:8px 0 12px;padding:4px 6px;color:oklch(0 0 0);background:rgb(26,79,160);font:700 20px serif;border-radius:5px;text-align:center;width:200px">a <b data-d="3">b</b>  c</p>`, { id: "2" });
  const inspect = (await messages()).findLast((m) => m.event === "select");
  expect(inspect).toMatchObject({ id: "2", inspect: { color: "#000000", background: "#1a4fa0", fontSize: 20, fontWeight: 700, align: "center", radius: 5, paddingBlock: 4, paddingInline: 6, marginStart: 8, marginEnd: 12, width: 200, parts: ["a", "c"], before: "1", after: null, sizable: true } });
  await page.evaluate(`f.contentWindow.postMessage({type:"try",id:"2",set:{color:"#ff0000",position:"fixed"}},"*")`);
  await page.evaluate(`f.contentWindow.postMessage({type:"restore",id:"2",top:0,view:null,scale:1,free:false},"*")`);
  expect((await messages()).findLast((m) => m.event === "select")).toMatchObject({ inspect: { color: "#ff0000" } });
  expect(await ops()).toEqual([]);
}, 20_000);

const area = (inner: string) => `<main data-flaeche data-d="1" style="position:relative;width:600px;height:400px;overflow:hidden">${inner}</main>`;
const block = (id: number, left: number, top: number, extra = "") => `<div data-d="${id}" style="position:absolute;left:${left}px;top:${top}px;width:100px;height:50px;background:#ccc">${extra}</div>`;
test.skipIf(!browser)("freie Fläche: Lage, Einrasten in der Mitte, Größe, Feinschub", async () => {
  // Mitte der Fläche ist 300, der Block ist 100 breit: genau mittig bei left 250
  await show(area(block(2, 100, 100, `<b data-d="3">x</b>`)), { free: true, id: "2" });
  await page.drag([150, 125], [295, 225]);
  expect(await ops()).toEqual([{ op: "style", id: "2", set: { left: 250, top: 200 } }]);
  await show(area(block(2, 100, 100)), { free: true, id: "2" });
  await page.drag([150, 125], [293, 225]);
  expect(await ops()).toEqual([{ op: "style", id: "2", set: { left: 243, top: 200 } }]);
  await show(area(block(2, 100, 100)), { free: true, id: "2" });
  await page.drag([150, 125], [295, 225], { held: "alt" });
  expect(await ops()).toEqual([{ op: "style", id: "2", set: { left: 245, top: 200 } }]);
  await show(area(block(2, 100, 100)), { free: true, id: "2" });
  await page.drag([200, 150], [240, 180]);
  await page.key("ArrowRight", "alt");
  await page.key("ArrowUp", "alt+shift");
  expect(await ops()).toEqual([{ op: "style", id: "2", set: { width: 140, height: 80 } }, { op: "style", id: "2", set: { left: 101, top: 100 } }, { op: "style", id: "2", set: { left: 101, top: 90 } }]);
  // Die Fläche selbst lässt sich nicht ziehen
  await page.drag([500, 300], [520, 330]);
  expect(await ops()).toHaveLength(3);
}, 30_000);

test.skipIf(!browser)("an der Überschrift gezogen kommt die Karte mit, sobald es aus ihr hinausgeht", async () => {
  const card = (n: number) => `<div data-d="${n}" style="height:100px"><h2 data-d="${n + 1}" style="margin:0;height:40px">K${n}</h2><p data-d="${n + 2}" style="margin:0;height:40px">x</p></div>`;
  await show(`<main data-d="1">${card(10)}${card(20)}${card(30)}</main>`);
  await page.drag([100, 220], [100, 20]);
  expect(await ops()).toEqual([{ op: "move", id: "30", next: "10", side: "before" }]);
  // Innerhalb der Karte bleibt es bei der Überschrift
  await page.drag([100, 120], [100, 175]);
  expect((await ops())[1]).toEqual({ op: "move", id: "11", next: "12", side: "after" });
}, 20_000);
test.skipIf(!browser)("ein Rahmen ohne Größe meldet sich erst, wenn er gemessen werden kann", async () => {
  await show(`<p data-d="1" style="margin:0">x</p>`, { id: "1", frame: "width:0;height:0" });
  expect(await messages()).toEqual([]);
  await page.evaluate(`f.style.width="300px";f.style.height="200px"`);
  expect((await messages()).find((m) => m.event === "select")).toMatchObject({ inspect: { width: 300 } });
  await page.evaluate(`f.style.width="400px"`);
  expect((await messages()).findLast((m) => m.event === "select")).toMatchObject({ inspect: { width: 400 } });
}, 20_000);

test("beim Ansehen gibt es nichts zum Anfassen", () => {
  expect(buildPreview("<html></html>", "ansehen", "abc")).not.toContain("attachShadow");
});

test.skipIf(!browser)("Probieren lässt sich spurlos zurücknehmen; mehrfach schieben zählt ab dem neuen Platz", async () => {
  await show(`<main data-d="1"><p data-d="2" style="padding:4px 9px 30px">a</p><p data-d="3">b</p><p data-d="4">c</p></main>`, { id: "2" });
  const height = async () => (await messages()).findLast((m) => m.event === "select")!;
  const before = await height();
  const tell = (command: object) => page.evaluate(`f.contentWindow.postMessage(${JSON.stringify(command)},"*")`);
  await tell({ type: "try", id: "2", set: { "padding-block": "50px" } });
  await tell({ type: "try", id: "2", set: {} });
  await page.evaluate(`f.style.width="700px"`);
  await Bun.sleep(100);
  expect((await height())).toMatchObject({ inspect: { height: (before as { inspect: { height: number } }).inspect.height, paddingBlock: 4 } });
  await page.click(5, 40);
  for (let i = 0; i < 2; i += 1) await page.key("ArrowDown", "alt");
  expect((await ops()).map((op) => op.op === "move" && op.next)).toEqual(["3", "4"]);
}, 20_000);
test.skipIf(!browser)("abgegeben wird der Rahmen erst, wenn niemand mehr tippt oder drückt", async () => {
  await show(`<p data-d="1" style="margin:0;height:60px">Hallo</p>`);
  const released = async () => (await messages()).filter((m) => m.event === "released").length;
  const ask = () => page.evaluate(`f.contentWindow.postMessage({type:"release"},"*")`);
  await ask();
  expect(await released()).toBe(1);
  await doubleClick(20, 10);
  await ask();
  await Bun.sleep(600);
  expect(await released()).toBe(1);
  await page.key("Escape");
  await Bun.sleep(500);
  expect(await released()).toBe(2);
}, 20_000);

// Einheiten der Zeichnung sind hier doppelt so groß wie auf dem Schirm
const logo = (inner: string) => `<svg data-logo data-d="1" viewBox="0 0 1600 1200" style="display:block;width:800px;height:600px">${inner}</svg>`;
type Matrix = Extract<CanvasOp, { op: "transform" }>;
const matrix = async () => (await ops()).filter((op): op is Matrix => op.op === "transform").map((op) => op.matrix);
test.skipIf(!browser)("Logo: Ziehen trifft auch in einer gedrehten Gruppe den Weg der Maus", async () => {
  await show(logo(`<g data-d="2" transform="rotate(90 400 400)"><rect data-d="3" x="300" y="300" width="200" height="200"/><rect data-d="4" x="700" y="300" width="60" height="60"/></g>`), { id: "3" });
  // 50 Bildschirmpunkte nach rechts sind 100 Einheiten, in der gedrehten Gruppe nach oben
  await page.drag([200, 200], [250, 200], { held: "alt" });
  const [m] = await matrix();
  expect(m.map((n) => Math.round(n))).toEqual([1, 0, 0, 1, 0, -100]);
}, 20_000);
test.skipIf(!browser)("Logo: Gruppe als Ganzes, Doppelklick wählt darin, Einrasten in der Mitte, Griff im Verhältnis, Feinschub", async () => {
  const group = logo(`<g data-d="2"><rect data-d="3" x="200" y="200" width="200" height="100"/><circle data-d="4" cx="700" cy="250" r="40"/></g><rect data-d="5" x="1200" y="900" width="100" height="100"/>`);
  await show(group);
  await page.click(150, 125);
  expect((await messages()).findLast((m) => m.event === "select")).toMatchObject({ id: "2", inspect: { svg: "gruppe" } });
  await doubleClick(150, 125);
  expect((await messages()).findLast((m) => m.event === "select")).toMatchObject({ id: "3", inspect: { svg: "form", fill: "#000000", stroke: null } });
  await page.click(350, 125);
  expect((await messages()).findLast((m) => m.event === "select")).toMatchObject({ id: "4" });
  // Mitte des Rechtecks auf (400, 300) bis auf 4 Punkte: rastet ein
  await show(group, { id: "5" });
  await page.drag([625, 475], [404, 297]);
  expect((await matrix())[0]).toEqual([1, 0, 0, 1, -450, -350]);
  await show(group, { id: "5" });
  await page.drag([650, 500], [700, 550]);
  expect((await matrix())[0]).toEqual([2, 0, 0, 2, -1200, -900]);
  await show(group, { id: "5" });
  await page.click(625, 475);
  await page.key("ArrowRight", "alt");
  await page.key("ArrowUp", "alt+shift");
  expect(await matrix()).toEqual([[1, 0, 0, 1, 1, 0], [1, 0, 0, 1, 0, -10]]);
  // Die Fläche selbst bleibt liegen
  const before = (await ops()).length;
  await page.drag([20, 580], [90, 500]);
  expect(await ops()).toHaveLength(before);
}, 40_000);
test.skipIf(!browser)("Logo: Text per Doppelklick tippen, Esc verwirft", async () => {
  await show(logo(`<g data-d="2"><text data-d="3" x="200" y="400" font-size="200">Kreis</text></g>`));
  await doubleClick(150, 185);
  await page.type("Runde & Co");
  await page.key("Enter");
  expect(await ops()).toEqual([{ op: "text", id: "3", part: 0, was: "Kreis", text: "Runde & Co" }]);
  await doubleClick(150, 185);
  await page.type("weg");
  await page.key("Escape");
  expect(await ops()).toHaveLength(1);
}, 20_000);
test.skipIf(!browser)("Logo: an einem Wortteil gezogen kommt der ganze Text mit; Größe auch per Taste", async () => {
  await show(logo(`<text data-d="2" x="200" y="400" font-size="200">Kaffee<tspan data-d="3">Haus</tspan></text><rect data-d="4" x="1200" y="900" width="100" height="100"/>`), { id: "3" });
  await page.drag([450, 180], [480, 200], { held: "alt" });
  expect((await ops()).at(-1)).toMatchObject({ op: "transform", id: "2" });
  await page.click(625, 475);
  await page.key("+", "alt");
  expect((await ops()).at(-1)).toEqual({ op: "transform", id: "4", matrix: [1.1, 0, 0, 1.1, -125, -95] });
}, 20_000);
