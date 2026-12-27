import { openPage } from "./browser";
import { withDesign } from "./capture";
import type { CanvasSize, DesignKind } from "./store";

const PHONE = 390;
const PHONE_HEIGHT = 844;
const INCH = 96;
const A4 = { width: 8.27, height: 11.69 };
const ICON_SIZES = [16, 32, 48, 256];

/**
 * Übernimmt nur, was bekannt und harmlos ist. Gelesen wird als HTML, gespeichert als XML: Ein Name mit Präfix wie x:script
 * wäre hier unbekannt und dort ein echtes Skript, deshalb zählt keiner davon. Ein Dokument aus DOMParser führt nichts aus und lädt nichts.
 */
const CLEAN = String.raw`((html) => {
  const NS = "http://www.w3.org/2000/svg";
  const svg = new DOMParser().parseFromString(html, "text/html").querySelector("svg[data-logo]");
  if (!svg) return null;
  const known = new Set("svg g defs symbol use path rect circle ellipse line polyline polygon text tspan textPath title desc linearGradient radialGradient stop clipPath mask pattern marker filter feBlend feColorMatrix feComponentTransfer feComposite feConvolveMatrix feDiffuseLighting feDisplacementMap feDistantLight feDropShadow feFlood feFuncA feFuncB feFuncG feFuncR feGaussianBlur feMerge feMergeNode feMorphology feOffset fePointLight feSpecularLighting feSpotLight feTile feTurbulence".split(" "));
  const calls = new Set("matrix translate translatex translatey scale scalex scaley rotate skewx skewy rgb rgba hsl hsla hwb lab lch oklab oklch color color-mix calc min max clamp blur drop-shadow opacity".split(" "));
  // Von allem, was etwas laden könnte, bleibt nur url(#…)
  const safe = (value) => !value.includes("\\") && !value.includes("/*") && [...value.matchAll(/([\w-]*)\(\s*["']?(.?)/g)].every(([, name, first]) => name === "" || calls.has(name.toLowerCase()) || (name.toLowerCase() === "url" && first === "#"));
  const xml = (text) => text.replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, "");
  const copy = (from) => {
    // Ein Verweis fällt weg, was er umschließt, gehört zum Bild
    const to = document.createElementNS(NS, from.localName === "a" ? "g" : from.localName);
    for (const { name, value } of from.attributes) {
      const clean = xml(value);
      if (/^(xlink:)?href$/.test(name)) { if (from.localName !== "a" && clean.trim().startsWith("#")) to.setAttribute("href", clean.trim()); continue; }
      if (/^[a-zA-Z][\w-]*$/.test(name) && !/^(on|data-|xmlns|src)/i.test(name) && safe(clean)) to.setAttribute(name, clean);
    }
    for (const node of from.childNodes) {
      if (node.nodeType === 3) to.append(xml(node.data));
      else if (node.nodeType === 1 && node.namespaceURI === NS && (node.localName === "a" || known.has(node.localName))) to.append(copy(node));
    }
    return to;
  };
  const clean = copy(svg);
  const [, , width, height] = svg.getAttribute("viewBox").trim().split(/[\s,]+/);
  clean.setAttribute("width", width);
  clean.setAttribute("height", height);
  const file = new XMLSerializer().serializeToString(clean);
  // Gegenprobe so, wie andere Programme die Datei lesen
  const again = [...new DOMParser().parseFromString(file, "image/svg+xml").querySelectorAll("*")];
  return again.every((element) => element.namespaceURI === NS && element.prefix === null && known.has(element.localName)) ? file : "";
})`;

/** Eigenständige SVG-Datei: gültiges XML, ohne Skripte und ohne Verweise nach draußen */
export async function logoSvg(html: string, signal?: AbortSignal): Promise<string> {
  const page = await openPage(PHONE, PHONE_HEIGHT, { offline: true, signal });
  try {
    const svg = await page.evaluate<string | null>(`${CLEAN}(${JSON.stringify(html)})`);
    if (typeof svg !== "string") throw new Error("Im Entwurf ist kein Logo.");
    if (!svg) throw new Error("Aus diesem Logo wird keine gültige SVG-Datei.");
    return `${svg}\n`;
  } finally { await page.close(); }
}

async function logoImages(html: string, sizes: number[]): Promise<Buffer[]> {
  const svg = (await logoSvg(html)).replace(/ width="[^"]*"/, ` width="100%"`).replace(/ height="[^"]*"/, ` height="100%"`);
  const side = 512;
  return withDesign(`<!doctype html><html><head><style>html,body{margin:0;background:none}svg{display:block}</style></head><body><div style="width:${side}px;height:${side}px">${svg}</div></body></html>`, side, async (page) => {
    await page.send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
    const images: Buffer[] = [];
    for (const size of sizes) {
      const { data } = await page.send<{ data: string }>("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: side, height: side, scale: size / side } });
      images.push(Buffer.from(data, "base64"));
    }
    return images;
  });
}

/** Quadratisch mit durchsichtigem Grund, das Logo eingepasst */
export async function logoPng(html: string, size: 512 | 1024): Promise<Buffer> { return (await logoImages(html, [size]))[0]; }

/** Windows-Symbol: ein Verzeichnis, dahinter die Bilder als PNG */
export async function logoIco(html: string): Promise<Buffer> {
  const images = await logoImages(html, ICON_SIZES);
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  for (const [i, image] of images.entries()) {
    const at = 6 + 16 * i;
    // 0 steht für 256
    head.writeUInt8(ICON_SIZES[i] % 256, at);
    head.writeUInt8(ICON_SIZES[i] % 256, at + 1);
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(image.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += image.length;
  }
  return Buffer.concat([head, ...images]);
}

/** Webseite in A4, Canvas eine Seite in ihrer Größe, App eine Seite je Ansicht */
export async function designPdf(html: string, kind: DesignKind, size?: CanvasSize): Promise<Buffer> {
  if (kind === "app") return appPdf(html);
  const paper = size ? { paperWidth: size.width / INCH, paperHeight: size.height / INCH, marginTop: 0, marginBottom: 0, marginLeft: 0, marginRight: 0, pageRanges: "1" } : { paperWidth: A4.width, paperHeight: A4.height };
  return withDesign(html, size?.width ?? 794, async (page) => Buffer.from((await page.send<{ data: string }>("Page.printToPDF", { printBackground: true, ...paper })).data, "base64"));
}

/** Leisten außerhalb der Ansichten gehören auf jede Seite; das gelingt nur als Bild je Ansicht */
async function appPdf(html: string): Promise<Buffer> {
  const views = await withDesign(html, PHONE, async (page) => {
    const count = Math.min(30, Math.max(1, await page.evaluate<number>(`document.querySelectorAll("[data-ansicht]").length`)));
    const images: Array<{ data: string; height: number }> = [];
    for (let i = 0; i < count; i += 1) {
      await page.evaluate(`document.querySelectorAll("[data-ansicht]").forEach((view, at) => { view.hidden = at !== ${i}; })`);
      const { cssContentSize } = await page.send<{ cssContentSize: { height: number } }>("Page.getLayoutMetrics");
      const height = Math.min(8000, Math.max(PHONE_HEIGHT, Math.ceil(cssContentSize.height)));
      const { data } = await page.send<{ data: string }>("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width: PHONE, height, scale: 2 } });
      images.push({ data, height });
    }
    return images;
  });
  const css = views.map(({ height }, i) => `@page a${i}{size:${PHONE}px ${height}px;margin:0}.a${i}{page:a${i};height:${height}px}`).join("");
  const body = views.map(({ data }, i) => `<img class="a${i}" src="data:image/png;base64,${data}" alt="">`).join("");
  return withDesign(`<!doctype html><html><head><style>${css}body{margin:0}img{display:block;width:${PHONE}px;break-inside:avoid}</style></head><body>${body}</body></html>`, PHONE,
    async (page) => Buffer.from((await page.send<{ data: string }>("Page.printToPDF", { printBackground: true, preferCSSPageSize: true })).data, "base64"));
}
