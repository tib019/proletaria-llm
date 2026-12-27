import { openPage } from "./browser";
import { exportHtml, designPolicy, withoutTricks } from "./preview";

const MAX_HEIGHT = 12_000;
const VIEW_HEIGHT = 844;
/** Zeit für Skripte und Einblendungen */
const SETTLE_MS = 400;
const ADDRESS = "http://entwurf.invalid/";

/** Der ganze Entwurf als Bild; bei einer Canvas genau ihre Fläche. Die Seite kommt aus dem Speicher, jede andere Anfrage wird abgebrochen. */
export async function capturePng(html: string, width: number, fixed?: number): Promise<Buffer> {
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
    const { cssContentSize } = await page.send<{ cssContentSize: { height: number } }>("Page.getLayoutMetrics");
    const height = fixed ?? Math.max(1, Math.ceil(cssContentSize.height));
    if (height > MAX_HEIGHT) throw new Error("Der Entwurf ist zu lang für ein Bild.");
    const { data } = await page.send<{ data: string }>("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 } });
    return Buffer.from(data, "base64");
  } finally { await page.close(); }
}
