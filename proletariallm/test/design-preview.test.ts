import { afterAll, expect, test } from "bun:test";
import { join } from "node:path";
import { buildPreview, capturePng, exportHtml, openPage } from "@/core/design";
import { normalizeImage } from "@/core/images";
import { findBrowser } from "@/runtime/documents/render";

const browser = Boolean(findBrowser());
const hits: string[] = [];
const outside = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (r) => { hits.push(new URL(r.url).pathname); return new Response("x", { headers: { "access-control-allow-origin": "*" } }); } });
const away = `http://127.0.0.1:${outside.port}`;
const pages = new Map<string, string>();
const ui = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (r) => { const html = pages.get(new URL(r.url).pathname); return html ? new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } }) : new Response("", { status: 404 }); } });
afterAll(() => { outside.stop(true); ui.stop(true); });

const attack = (tag: string) => `<script nonce="geraten">new Image().src="${away}/${tag}/vor-html"</script><!doctype html><html><head><meta http-equiv="refresh" content="0;url=${away}/${tag}/refresh">
<link rel="stylesheet" href="${away}/${tag}/css"><style>body{background:url(${away}/${tag}/hintergrund)}</style></head><body><img src="${away}/${tag}/bild"><iframe src="${away}/${tag}/rahmen"></iframe>
<form action="${away}/${tag}/formular"><button data-d="1" id="b">Los</button></form>
<script>window.lief=1;let e="gesperrt";try{e=parent.document.title}catch{};parent.postMessage({eltern:e},"*");fetch("${away}/${tag}/fetch").catch(()=>{});document.forms[0].submit();setTimeout(()=>{location.href="${away}/${tag}/wechsel"},50);try{top.location.href="${away}/${tag}/oben"}catch{}</script></body></html>`;

const js = (text: string) => JSON.stringify(text).replace(/</g, "\\u003c");
/** Wie die Oberfläche: ein Rahmen, dazu alle Nachrichten daraus */
async function shell(path: string, inner: string, guarded: boolean): Promise<string> {
  const policy = guarded ? (await Bun.file(join(import.meta.dir, "../src/client/web/ui/index.html")).text()).match(/<meta http-equiv="Content-Security-Policy"[^>]*>/)?.[0] ?? "KEINE REGEL" : "";
  pages.set(path, `<!doctype html><html><head><title>geheim</title>${policy}</head><body style="margin:0"><iframe ${guarded ? `sandbox="allow-scripts"` : ""} style="border:0;width:400px;height:500px"></iframe><script>window.post=[];addEventListener("message",e=>post.push(e.data));document.querySelector("iframe").srcdoc=${js(inner)}</script></body></html>`);
  return `http://127.0.0.1:${ui.port}${path}`;
}
const seen = (tag: string) => hits.filter((h) => h.startsWith(`/${tag}/`)).map((h) => h.split("/")[2]);

test.skipIf(!browser)("aus dem Entwurf erreicht nichts das Netz oder die Oberfläche; ohne Schutz schon", async () => {
  const run = async (tag: string, inner: string, guarded: boolean) => {
    const page = await openPage(800, 600);
    try {
      await page.goto(await shell(`/${tag}`, inner, guarded));
      await Bun.sleep(1200);
      return { post: await page.evaluate<Array<Record<string, unknown>>>("window.post ?? []"), title: await page.evaluate<string>("document.title") };
    } finally { await page.close(); }
  };
  const [edit, view, open] = await Promise.all([
    run("bearbeiten", buildPreview(attack("bearbeiten"), "bearbeiten", "abc"), true),
    run("ansehen", buildPreview(attack("ansehen"), "ansehen", "abc"), true),
    run("offen", attack("offen"), false)
  ]);
  expect(seen("bearbeiten")).toEqual([]);
  expect(seen("ansehen")).toEqual([]);
  // Beim Bearbeiten läuft nur die Canvas, beim Ansehen auch der Entwurf, aber ohne Zugriff nach oben
  expect(edit.post.some((m) => "eltern" in m)).toBe(false);
  expect(edit.post).toContainEqual({ type: "canvas", event: "ready" });
  expect(view.post).toEqual([{ eltern: "gesperrt" }]);
  expect([edit.title, view.title]).toEqual(["geheim", "geheim"]);
  // Gegentest: dieselbe Seite kommt ohne Schutz durch
  expect(seen("offen")).toEqual(expect.arrayContaining(["bild", "fetch", "vor-html"]));
  expect(seen("offen").some((h) => ["refresh", "wechsel", "oben", "formular"].includes(h))).toBe(true);
  expect(open.title).not.toBe("geheim");
}, 40_000);

test.skipIf(!browser)("Auswählen mit Maus und Tastatur, Links tun nichts", async () => {
  const page = await openPage(800, 600);
  try {
    const inner = `<!doctype html><html><body style="margin:0"><main data-d="1"><a href="#x" data-d="2" style="display:block;height:60px">Zum <b>Kreis</b></a><button data-d="3" disabled style="display:block;height:60px">Anmelden</button></main></body></html>`;
    await page.goto(await shell("/wahl", buildPreview(inner, "bearbeiten", "abc"), true));
    await Bun.sleep(400);
    await page.click(10, 20);
    await page.click(10, 90);
    for (const key of ["Escape", "Escape", "ArrowDown", "ArrowDown"]) await page.key(key);
    await Bun.sleep(200);
    const post = await page.evaluate<Array<{ event: string; id?: string | null; label?: string }>>("window.post");
    expect(post.filter((m) => m.event === "select").map((m) => [m.id, m.label])).toEqual([
      ["2", "Link Zum Kreis"], ["3", "Knopf Anmelden"], ["1", "Hauptbereich"], [null, ""], ["1", "Hauptbereich"], ["2", "Link Zum Kreis"]
    ]);
  } finally { await page.close(); }
}, 30_000);

test("die Regel steht vor allem, was der Entwurf mitbringt", () => {
  const html = buildPreview(attack("x"), "ansehen", "abc");
  expect(html.indexOf("Content-Security-Policy")).toBeLessThan(html.indexOf("vor-html"));
  expect(html).not.toMatch(/http-equiv="refresh"/i);
  expect(html).not.toContain("geraten");
  expect(buildPreview("<html></html>", "bearbeiten", "abc")).toContain("script-src 'nonce-abc'");
  expect(() => buildPreview("<html></html>", "bearbeiten", `x"><script>`)).toThrow();
});
test("der Export enthält keine Kennungen", () => {
  expect(exportHtml(`<html><body><p data-d="1">a</p></body></html>`)).toBe("<html><body><p>a</p></body></html>");
});

test.skipIf(!browser)("PNG in voller Höhe, ohne dass bildschirmhohe Flächen mitwachsen, und ohne Netz", async () => {
  const html = `<!doctype html><html><head><style>body{margin:0}.a{height:100vh;background:#e63946}.b{height:1300px;background:#1d3557}</style></head><body><div class="a"></div><div class="b"></div><script>fetch("${away}/png/fetch").catch(()=>{});document.title="x"</script></body></html>`;
  const [phone, long] = await Promise.allSettled([capturePng(html, 390), capturePng(html.replace("1300px", "20000px"), 390)]);
  if (phone.status !== "fulfilled") throw phone.reason;
  const { metadata } = { metadata: (Bun as unknown as { Image: new (b: Uint8Array) => { metadata(): Promise<{ width: number; height: number }> } }).Image };
  expect(await new metadata(phone.value).metadata()).toMatchObject({ width: 390, height: 844 + 1300 });
  expect(long).toMatchObject({ status: "rejected", reason: expect.objectContaining({ message: "Der Entwurf ist zu lang für ein Bild." }) });
  expect(seen("png")).toEqual([]);
  expect((await normalizeImage(phone.value)).ext).toBe("png");
}, 40_000);
