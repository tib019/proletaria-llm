import { afterEach, expect, test } from "bun:test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { createUiHub } from "@/client/web";
import { startUiServer } from "@/client/web/server";
import { createAppRuntime, shutdownRuntime, type AppRuntime } from "@/core/app/runtime";
import { openPage, type BrowserPage } from "@/core/design";
import { findBrowser } from "@/runtime/documents/render";
import { tempDir } from "./helpers";

let runtime: AppRuntime | undefined;
let stop: (() => void) | undefined;
let page: BrowserPage | undefined;
afterEach(async () => { await page?.close(); page = undefined; stop?.(); stop = undefined; if (runtime) await shutdownRuntime(runtime); runtime = undefined; });

const body = `<h1 data-d="1">Eins</h1><p data-d="2">Zwei</p><p data-d="3">Drei</p><p data-d="4">Vier</p>`;
/** Das echte Fenster in Chrome. Jede Vorschau kommt erst nach delay, wie auf einem langsamen Rechner. */
async function setup(delay: number, content = body) {
  const cwd = await tempDir();
  const dir = join(cwd, "design", "t");
  await mkdir(dir, { recursive: true });
  await Bun.write(join(dir, "design.json"), JSON.stringify({ title: "T", kind: "webseite", purpose: "", createdAt: "" }));
  await Bun.write(join(dir, "entwurf.html"), `<!doctype html><html><head><title>T</title><style>body{margin:0}h1,p{height:80px;margin:0;font-size:16px}</style></head><body>${content}</body></html>`);
  runtime = await createAppRuntime(cwd, { providerId: "stub-local", fresh: true });
  const hub = createUiHub(runtime);
  const ui = startUiServer(hub, { port: 0, key: "k" });
  stop = () => ui.stop();
  await hub.handle({ type: "design_open", name: "t" });
  const p = page = await openPage(1700, 900);
  await p.goto(`http://127.0.0.1:${ui.port}/auth?key=k`);
  const until = async (expression: string) => { for (let i = 0; i < 200 && !(await p.evaluate<boolean>(expression)); i += 1) await Bun.sleep(50); };
  await until(`[...document.querySelectorAll("button.nav")].some((b)=>b.textContent.includes("Design"))`);
  await p.evaluate(`{const get=window.fetch;window.fetch=async(...a)=>{const r=await get(...a);if(String(a[0]).includes("/preview"))await new Promise((d)=>setTimeout(d,${delay}));return r}}`);
  await p.evaluate(`[...document.querySelectorAll("button.nav")].find((b)=>b.textContent.includes("Design")).click()`);
  await until(`document.querySelectorAll(".stage iframe").length===1&&document.querySelector(".stage iframe").srcdoc.length>0`);
  await Bun.sleep(700);
  const box = await p.evaluate<{ x: number; y: number; s: number }>(`(()=>{const f=document.querySelector(".stage iframe"),r=f.getBoundingClientRect();return{x:r.x,y:r.y,s:r.width/f.offsetWidth}})()`);
  const press = async (row: number, clickCount = 1) => {
    const at = { x: box.x + 15 * box.s, y: box.y + (80 * row + 12) * box.s, button: "left" };
    await p.send("Input.dispatchMouseEvent", { type: "mousePressed", ...at, buttons: 1, clickCount });
    await Bun.sleep(70);
    await p.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...at, buttons: 0, clickCount });
  };
  const double = async (row: number) => { await press(row); await Bun.sleep(80); await press(row, 2); await Bun.sleep(100); };
  return { p, hub, press, double, source: async () => (await Bun.file(join(dir, "entwurf.html")).text()).match(/<body>([\s\S]*)<\/body>/)![1], chosen: () => p.evaluate<string>(`document.querySelector(".design-props legend")?.textContent??""`) };
}

test.skipIf(!findBrowser())("Tippen übersteht einen neuen Stand, auch wenn die Vorschau hinterherhinkt", async () => {
  const { p, hub, double, press, source, chosen } = await setup(150);
  await double(1);
  await p.type("AAA");
  await double(2);
  await p.type("BBB");
  // Ein zweites Fenster ändert etwas anderes
  await hub.handle({ type: "design_edit_by_hand", name: "t", op: { op: "text", id: "4", part: 0, text: "Fern" } });
  await Bun.sleep(1500);
  await p.key("Backspace");
  await p.type("C");
  await p.key("Enter");
  await Bun.sleep(900);
  expect(await source()).toMatch(/>AAA<\/p><p[^>]*>BB[BC]*C<\/p><p[^>]*>Fern</);
  // Tippen, dann einfach anderswohin klicken: gewählt ist das Angeklickte
  await double(1);
  await p.type("Neu");
  await press(3);
  await Bun.sleep(1000);
  expect(await chosen()).toBe("Absatz Fern");
  expect(await p.evaluate<number>(`document.querySelectorAll(".stage iframe").length`)).toBe(1);
}, 40_000);

test.skipIf(!findBrowser())("schnelles Schieben mit der Tastatur verliert keinen Schritt", async () => {
  const { p, press, source } = await setup(0);
  await press(0);
  await Bun.sleep(400);
  for (let i = 0; i < 3; i += 1) { await p.key("ArrowDown", "alt"); await Bun.sleep(33); }
  await Bun.sleep(900);
  expect((await source()).replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean)).toEqual(["Zwei", "Drei", "Vier", "Eins"]);
}, 30_000);

test.skipIf(!findBrowser())("abgelehnter Text verschwindet aus dem Feld und wird nicht noch einmal geschickt", async () => {
  const { p, press, source } = await setup(0, `<ul data-d="1" style="margin:0;padding:0;list-style:none"><li data-d="2" style="height:80px">Eins<li data-d="3">Zwei</ul>`);
  const field = () => p.evaluate<string>(`document.querySelector(".design-props textarea")?.value??"(kein Feld)"`);
  await press(0);
  await Bun.sleep(500);
  expect(await field()).toBe("Eins");
  const before = await source();
  await p.evaluate(`{const t=document.querySelector(".design-props textarea");t.focus();t.select()}`);
  await p.send("Input.insertText", { text: "Neu" });
  expect(await field()).toBe("Neu");
  await p.key("Enter");
  await Bun.sleep(1200);
  expect(await p.evaluate<string>(`document.querySelector(".design-problem")?.textContent??""`)).toContain("schließendes Tag");
  expect(await field()).toBe("Eins");
  expect(await source()).toBe(before);
}, 30_000);

test.skipIf(!findBrowser())("ein eingefügtes Bild ändert den Entwurf nur, wenn er zu sehen ist", async () => {
  const { p, source } = await setup(0);
  const show = (name: string) => p.evaluate(`[...document.querySelectorAll("button.nav")].find((b)=>b.textContent.includes("${name}")).click()`);
  const paste = () => p.evaluate(`(async()=>{const c=document.createElement("canvas");c.width=c.height=8;c.getContext("2d").fillRect(0,0,8,8);const blob=await new Promise((d)=>c.toBlob(d));const data=new DataTransfer();data.items.add(new File([blob],"a.png",{type:"image/png"}));document.body.dispatchEvent(new ClipboardEvent("paste",{clipboardData:data,bubbles:true,cancelable:true}))})()`);
  await show("Agent");
  await paste();
  await Bun.sleep(1200);
  expect(await source()).not.toContain("bilder/");
  await show("Design");
  await paste();
  await Bun.sleep(1200);
  expect(await source()).toContain("bilder/");
}, 20_000);
