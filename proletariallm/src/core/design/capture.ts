import { openPage, type BrowserPage } from "./browser";
import { exportHtml, designPolicy, withoutTricks } from "./preview";

const MAX_HEIGHT = 12_000;
const VIEW_HEIGHT = 844;
/** Zeit für Skripte und Einblendungen */
const SETTLE_MS = 400;
/** Zum Messen reicht, dass alles steht */
export const MEASURE_MS = 100;
const ADDRESS = "http://entwurf.invalid/";

/** Zeigt den Entwurf in einem unsichtbaren Browser. Die Seite kommt aus dem Speicher, jede andere Anfrage wird abgebrochen. */
export async function withDesign<T>(html: string, width: number, use: (page: BrowserPage) => Promise<T>, { settle = SETTLE_MS, signal }: { settle?: number; signal?: AbortSignal } = {}): Promise<T> {
  const page = await openPage(width, VIEW_HEIGHT, { offline: true, signal });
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
    await Bun.sleep(settle);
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
