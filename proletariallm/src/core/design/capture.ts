import { openPage, type BrowserPage } from "./browser";
import { exportHtml, designPolicy, withoutTricks } from "./preview";

const MAX_HEIGHT = 12_000;
const VIEW_HEIGHT = 844;
/** Zeit für Skripte und Einblendungen */
const SETTLE_MS = 400;
const ADDRESS = "http://entwurf.invalid/";

/** Zeigt den Entwurf in einem unsichtbaren Browser. Die Seite kommt aus dem Speicher, jede andere Anfrage wird abgebrochen. */
export async function withDesign<T>(html: string, width: number, use: (page: BrowserPage) => Promise<T>): Promise<T> {
  const page = await openPage(width, VIEW_HEIGHT, { offline: true });
  try {
    let served = false;
    page.on("Fetch.requestPaused", ({ requestId, request }) => {
      const first = !served && (request as { url: string }).url === ADDRESS;
      served ||= first;
      const answer = first
        ? page.send("Fetch.fulfillRequest", {
          requestId, responseCode: 200, body: Buffer.from(withoutTricks(exportHtml(html))).toString("base64"),
          responseHeaders: [{ name: "content-type", value: "text/html; charset=utf-8" }, { name: "content-security-policy", value: `sandbox allow-scripts; ${designPolicy("'unsafe-inline'")}` }]
        })
        : page.send("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" });
      answer.catch(() => { /* Seite schon geschlossen */ });
    });
    await page.send("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
    await page.goto(ADDRESS);
    await Bun.sleep(SETTLE_MS);
    return await use(page);
  } finally { await page.close(); }
}

/** Der ganze Entwurf als Bild; bei einer Canvas genau ihre Fläche. */
export async function capturePng(html: string, width: number, fixed?: number): Promise<Buffer> {
  return withDesign(html, width, async (page) => {
    const { cssContentSize } = await page.send<{ cssContentSize: { height: number } }>("Page.getLayoutMetrics");
    const height = fixed ?? Math.max(1, Math.ceil(cssContentSize.height));
    if (height > MAX_HEIGHT) throw new Error("Der Entwurf ist zu lang für ein Bild.");
    const { data } = await page.send<{ data: string }>("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 } });
    return Buffer.from(data, "base64");
  });
}

const MAX_CLASHES = 6;
/** Läuft im Entwurf: je Element die Zeilen seiner eigenen Texte, dann jedes Paar vergleichen */
const MEASURE = String.raw`(() => {
  const area = document.querySelector("[data-flaeche]")?.getBoundingClientRect();
  if (!area) return [];
  const name = (element) => "„" + element.innerText.replace(/\s+/g, " ").trim().slice(0, 50) + "“";
  const found = [];
  for (const element of document.querySelectorAll("[data-flaeche] > *")) {
    if (element.localName === "svg" || getComputedStyle(element).visibility === "hidden") continue;
    const lines = [];
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(walker.currentNode);
      if (walker.currentNode.data.trim()) lines.push(...[...range.getClientRects()].filter((line) => line.width > 1 && line.height > 1));
    }
    if (lines.length) found.push({ element, lines });
  }
  const out = [];
  for (const [i, { element, lines }] of found.entries()) {
    if (lines.some((line) => line.left < area.left - 2 || line.top < area.top - 2 || line.right > area.right + 2 || line.bottom > area.bottom + 2)) out.push(name(element) + " ragt über den Rand.");
    for (const other of found.slice(i + 1)) {
      // Zeilen dicht untereinander berühren sich immer etwas; erst ein Siebtel der Höhe stört
      const clash = lines.some((a) => other.lines.some((b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > Math.min(a.height, b.height) / 7));
      if (clash) out.push(name(element) + " und " + name(other.element) + " überdecken sich.");
    }
  }
  return out;
})()`;

/** Wo auf einer Canvas Text übereinander oder über den Rand läuft. Wie breit eine Schrift wirklich wird, weiß nur der Browser. */
export async function textClashes(html: string, width: number): Promise<string[]> {
  const found = await withDesign(html, width, (page) => page.evaluate<unknown>(MEASURE));
  return Array.isArray(found) ? found.filter((line): line is string => typeof line === "string").slice(0, MAX_CLASHES).map((line) => line.slice(0, 200)) : [];
}
