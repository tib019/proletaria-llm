import type { BrowserPage } from "./browser";
import { MEASURE_MS, withDesign } from "./capture";
import { logoSvg } from "./export";
import { wrongWeekdays } from "./dates";
import { duplicateIds } from "./ids";
import { missingPictures } from "./pictures";
import type { CanvasSize, DesignKind } from "./store";

export interface Finding {
  kind: "ueberdeckt" | "rand" | "ueberlauf" | "kontrast" | "kennung" | "bild" | "datum";
  /** fertiger Satz, der das Element nennt */
  text: string;
}
const KINDS: Finding["kind"][] = ["bild", "ueberdeckt", "rand", "ueberlauf", "kontrast", "datum", "kennung"];
const MAX_FINDINGS = 8;
const PHONE = 390;
const DESKTOP = 1280;
const LONGEST = 1280;
/** Ein Entwurf, der den Browser aufhält, soll nicht auch noch den Auftrag aufhalten */
const PATIENCE_MS = 15_000;
const patience = (signal?: AbortSignal) => AbortSignal.any([AbortSignal.timeout(PATIENCE_MS), ...(signal ? [signal] : [])]);

/** Läuft im Entwurf. phone: auf seitliches Rollen achten */
const MEASURE = String.raw`((phone) => {
  const area = document.querySelector("[data-flaeche]") ?? document.querySelector("svg[data-logo]");
  const logo = area?.localName === "svg";
  const out = [];
  const note = (kind, text) => out.push({ kind, text });
  const short = (text) => "„" + text.replace(/\s+/g, " ").trim().slice(0, 50) + "“";
  const name = (element) => { const text = (element.innerText ?? element.textContent ?? "").trim(); return element.localName + (element.id ? "#" + element.id : "") + (text ? " " + short(text) : ""); };
  const sheet = new CSSStyleSheet();
  sheet.replaceSync("*{pointer-events:auto!important;animation:none!important;transition:none!important}");
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];

  const paint = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  // Der Kasten einer Zeile ist viel höher als ihre Buchstaben; gefragt ist, was man sieht
  const inks = new Map();
  const ink = (element) => {
    if (inks.has(element)) return inks.get(element);
    const style = getComputedStyle(element);
    paint.font = [style.fontStyle, style.fontWeight, style.fontSize, style.fontFamily].join(" ");
    const range = document.createRange();
    const found = [];
    for (const node of element.childNodes) {
      if (node.nodeType !== 3) continue;
      let at = 0;
      for (const char of node.data.slice(0, 3000)) {
        range.setStart(node, at);
        range.setEnd(node, at += char.length);
        if (!char.trim()) continue;
        const cell = range.getBoundingClientRect();
        if (!cell.height) continue;
        const size = paint.measureText(style.textTransform === "uppercase" ? char.toUpperCase() : char);
        const scale = cell.height / (size.fontBoundingBoxAscent + size.fontBoundingBoxDescent);
        const base = cell.top + size.fontBoundingBoxAscent * scale;
        found.push({ left: cell.left, right: cell.right, top: base - size.actualBoundingBoxAscent * scale, bottom: base + size.actualBoundingBoxDescent * scale });
      }
    }
    inks.set(element, found);
    return found;
  };

  if (logo) {
    const box = area.getBoundingClientRect();
    const slack = Math.max(box.width, box.height) / 100;
    const all = [];
    const over = (own) => own.left < box.left - slack || own.top < box.top - slack || own.right > box.right + slack || own.bottom > box.bottom + slack;
    for (const part of area.children) {
      const shapes = [part, ...part.querySelectorAll("*")].filter((one) => one.getClientRects().length && !one.closest("defs,symbol,clipPath,mask,pattern,marker,[clip-path],[mask]"));
      for (const one of shapes) if (/^(text|tspan|textPath)$/.test(one.localName)) all.push(...ink(one)); else if (one.localName !== "g") all.push(one.getBoundingClientRect());
      if (shapes.some((one) => /^(text|tspan|textPath)$/.test(one.localName) ? ink(one).some(over) : one.localName !== "g" && over(one.getBoundingClientRect()))) note("rand", name(part) + " ragt über den Rand des Logos.");
      for (const one of shapes) {
        if (!/^(text|tspan|textPath)$/.test(one.localName)) continue;
        // Neun Stellen je Buchstabe: Liegt an dreien etwas anderes obenauf, ist er nicht mehr zu lesen
        const hidden = ink(one).filter((char) => [1, 2, 3].flatMap((x) => [1, 2, 3].map((y) => document.elementFromPoint(char.left + (char.right - char.left) * x / 4, char.top + (char.bottom - char.top) * y / 4)))
          .filter((top) => top?.ownerSVGElement && !/^(text|tspan|textPath)$/.test(top.localName) && one.compareDocumentPosition(top) & Node.DOCUMENT_POSITION_FOLLOWING).length >= 3).length;
        if (hidden) note("ueberdeckt", "Eine Form verdeckt " + (hidden === 1 ? "einen Buchstaben" : hidden + " Buchstaben") + " von " + short(one.textContent) + ".");
      }
    }
    const words = [...area.querySelectorAll("text")].map((element) => ({ element, chars: [element, ...element.querySelectorAll("*")].flatMap(ink) }));
    const size = (one) => (one.right - one.left) * (one.bottom - one.top);
    // Monogramme dürfen sich verschränken; erst ein Drittel des kleineren Buchstabens macht ihn unlesbar
    const onTop = (m, n) => Math.max(0, Math.min(m.right, n.right) - Math.max(m.left, n.left)) * Math.max(0, Math.min(m.bottom, n.bottom) - Math.max(m.top, n.top)) > Math.min(size(m), size(n)) / 3;
    for (const [i, a] of words.entries()) for (const b of words.slice(i + 1)) if (a.chars.some((m) => b.chars.some((n) => onTop(m, n)))) note("ueberdeckt", short(a.element.textContent) + " und " + short(b.element.textContent) + " liegen aufeinander und sind nicht zu lesen. Nebeneinander oder versetzt anordnen.");
    if (all.length && !out.length) {
      const unit = area.viewBox.baseVal.width / box.width;
      const [left, top, right, bottom] = [Math.min(...all.map((one) => one.left)), Math.min(...all.map((one) => one.top)), Math.max(...all.map((one) => one.right)), Math.max(...all.map((one) => one.bottom))];
      const share = (value, whole) => Math.round(value / whole * 100);
      const [x, y] = [share((left + right) / 2 - box.left - box.width / 2, box.width), share((top + bottom) / 2 - box.top - box.height / 2, box.height)];
      if (Math.abs(x) > 5 || Math.abs(y) > 10) note("rand", "Das Logo sitzt nicht mittig in der viewBox: " + [Math.abs(x) > 5 ? Math.abs(x) + " % zu weit " + (x < 0 ? "links" : "rechts") : "", Math.abs(y) > 10 ? Math.abs(y) + " % zu weit " + (y < 0 ? "oben" : "unten") : ""].filter(Boolean).join(", ") + ". Alle Teile zusammen in <g transform=\"translate(" + Math.round((box.left + box.width / 2 - (left + right) / 2) * unit) + " " + Math.round((box.top + box.height / 2 - (top + bottom) / 2) * unit) + ")\"> setzen.");
      if (Math.max(share(right - left, box.width), share(bottom - top, box.height)) < 60) note("rand", "Das Logo ist zu klein: Es füllt die viewBox nur zu " + Math.max(share(right - left, box.width), share(bottom - top, box.height)) + " %. Größer zeichnen oder die viewBox enger fassen.");
    }
    return out;
  }

  // ---- Texte mit ihren sichtbaren Zeilen
  const clipped = (line, element) => {
    let { left, top, right, bottom } = line;
    for (let outer = element; outer && outer !== document.body; outer = outer.parentElement) {
      if (area && outer === area) break;
      if (getComputedStyle(outer).overflow === "visible") continue;
      const box = outer.getBoundingClientRect();
      left = Math.max(left, box.left); top = Math.max(top, box.top); right = Math.min(right, box.right); bottom = Math.min(bottom, box.bottom);
    }
    return { left, top, right, bottom, height: bottom - top };
  };
  const texts = [];
  for (const element of document.querySelectorAll("body *")) {
    if (texts.length >= 400) break;
    if (element.closest("svg,select,textarea,script,style,noscript")) continue;
    const nodes = [...element.childNodes].filter((node) => node.nodeType === 3 && node.data.trim());
    if (!nodes.length || !element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const lines = nodes.flatMap((node) => { const range = document.createRange(); range.selectNodeContents(node); return [...range.getClientRects()]; })
      .map((line) => clipped(line, element)).filter((line) => line.right - line.left > 1 && line.bottom - line.top > 1);
    if (!lines.length) continue;
    // Auf der Fläche zählt jedes direkte Kind als ein Stück
    const unit = area ? [...area.children].find((child) => child.contains(element)) ?? element : element;
    let floats = false;
    for (let outer = element; outer; outer = outer.parentElement) if (/fixed|sticky/.test(getComputedStyle(outer).position)) floats = true;
    texts.push({ element, unit, lines, floats });
  }
  const said = new Set();
  const once = (kind, text) => { if (!said.has(text)) { said.add(text); note(kind, text); } };
  if (area) {
    const box = area.getBoundingClientRect();
    for (const { unit, lines } of texts) if (lines.some((line) => line.left < box.left - 2 || line.top < box.top - 2 || line.right > box.right + 2 || line.bottom > box.bottom + 2)) once("rand", short(unit.innerText) + " ragt über den Rand.");
  }
  for (const [i, a] of texts.entries()) for (const b of texts.slice(i + 1)) {
    if (a.unit === b.unit || a.floats !== b.floats) continue;
    // Erst die Kästen, dann nur dort die Buchstaben: So bleibt es auch bei langen Seiten schnell
    const both = (m, n) => { const cut = { left: Math.max(m.left, n.left), right: Math.min(m.right, n.right), top: Math.max(m.top, n.top), bottom: Math.min(m.bottom, n.bottom) }; return cut.right - cut.left > 1 && cut.bottom - cut.top > 1 ? cut : null; };
    if (a.lines.some((m) => b.lines.some((n) => { const cut = both(m, n); if (!cut) return false; const near = ink(b.element).filter((one) => both(one, cut)); return near.length > 0 && ink(a.element).some((one) => { const own = both(one, cut); return own && near.some((other) => both(own, other)); }); }))) once("ueberdeckt", short(a.unit.innerText) + " und " + short(b.unit.innerText) + " überdecken sich.");
  }

  // ---- Seitliches Rollen am Handy
  const cutOff = [document.documentElement, document.body].some((element) => /hidden|clip/.test(getComputedStyle(element).overflowX));
  if (phone && document.scrollingElement.scrollWidth > innerWidth + 1) {
    const rolls = (element) => { for (let outer = element.parentElement; outer && outer !== document.body; outer = outer.parentElement) if (getComputedStyle(outer).overflowX !== "visible") return true; return false; };
    // Rollt die Seite gar nicht, stört nur Text, der mittendrin abgeschnitten ist, nicht ein Menü, das daneben wartet
    const wide = cutOff ? [] : [...document.querySelectorAll("body *")].filter((element) => element.getClientRects().length && element.getBoundingClientRect().right > innerWidth + 1 && !rolls(element));
    const causes = wide.filter((element) => !wide.includes(element.parentElement)).slice(0, 2);
    const long = causes.length ? [] : texts.filter(({ element, lines }) => lines.some((line) => line.right > innerWidth + 1 && (!cutOff || line.left < innerWidth - 1)) && !rolls(element)).slice(0, 2).map(({ element }) => element);
    for (const element of [...causes, ...long]) note("ueberlauf", "Bei " + innerWidth + " px Breite ragt " + name(element) + " rechts hinaus.");
    if (!cutOff && !causes.length && !long.length) note("ueberlauf", "Bei " + innerWidth + " px Breite rollt die Seite seitlich.");
  }

  // ---- Kontrast, nur auf einfarbigem Grund
  const rgba = (color) => { paint.clearRect(0, 0, 1, 1); paint.fillStyle = "#000"; paint.fillStyle = color; paint.fillRect(0, 0, 1, 1); return [...paint.getImageData(0, 0, 1, 1).data]; };
  const light = ([r, g, b]) => { const [x, y, z] = [r, g, b].map((part) => { const c = part / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * x + 0.7152 * y + 0.0722 * z; };
  const hex = (color) => "#" + color.slice(0, 3).map((part) => Math.round(part).toString(16).padStart(2, "0")).join("");
  const probe = document.createElement("div");
  probe.style.cssText = "position:fixed;background:Canvas";
  document.body.append(probe);
  // Bei dunklem Farbschema ist auch die leere Seite dunkel
  const sheetColor = rgba(getComputedStyle(probe).backgroundColor);
  probe.remove();
  const painted = (element, pseudo) => { const style = getComputedStyle(element, pseudo); return !/^(none|normal)$/.test(style.content) && (style.backgroundImage !== "none" || rgba(style.backgroundColor)[3] > 0); };
  const ground = (element) => {
    const range = document.createRange();
    range.selectNodeContents([...element.childNodes].find((node) => node.nodeType === 3 && node.data.trim()));
    let [line] = range.getClientRects();
    if (!line) return null;
    if (line.top < 0 || line.bottom > innerHeight) { element.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" }); [line] = range.getClientRects(); }
    const stack = document.elementsFromPoint(line.left + Math.min(line.width / 2, 40), line.top + line.height / 2);
    const at = stack.indexOf(element);
    if (at < 0) return null;
    for (const under of stack.slice(at)) {
      const style = getComputedStyle(under);
      if (style.backgroundImage !== "none" || Number(style.opacity) < 1 || (under !== element && ["img", "video", "canvas", "svg", "picture"].includes(under.localName)) || under.ownerSVGElement) return null;
      if (painted(under, "::before") || painted(under, "::after")) return null;
      const color = rgba(style.backgroundColor);
      if (color[3] === 255) return color;
      if (color[3] > 0) return null;
    }
    return sheetColor;
  };
  const pairs = new Set();
  for (const { element } of texts) {
    if (element.closest(":disabled,[aria-disabled=true]")) continue;
    const style = getComputedStyle(element);
    const back = ground(element);
    if (!back) continue;
    const front = rgba(style.color);
    if (front[3] === 0) continue;
    const mixed = front.slice(0, 3).map((part, i) => (part * front[3] + back[i] * (255 - front[3])) / 255);
    const [a, b] = [light(mixed), light(back)];
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    const size = parseFloat(style.fontSize);
    const need = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700) ? 3 : 4.5;
    const pair = hex(mixed) + hex(back) + need;
    if (ratio >= need - 0.05 || pairs.has(pair)) continue;
    pairs.add(pair);
    const number = (value) => value.toFixed(1).replace(".", ",");
    note("kontrast", short(element.innerText) + " hat zu wenig Kontrast: " + hex(mixed) + " auf " + hex(back) + " ergibt " + number(ratio) + ":1, nötig sind " + number(need) + ":1.");
  }
  scrollTo(0, 0);
  return out;
})`;

async function measure(page: BrowserPage, phone: boolean): Promise<Finding[]> {
  const found = await page.evaluate<unknown>(`${MEASURE}(${phone})`);
  if (!Array.isArray(found)) return [];
  // Der Entwurf ist fremder Code und könnte die Messung verändern
  return (found as Array<Partial<Finding> | null>).flatMap((one) => (one && KINDS.includes(one.kind!) && typeof one.text === "string" ? [{ kind: one.kind!, text: one.text.slice(0, 260) }] : []));
}

const viewCount = (page: BrowserPage) => page.evaluate<number>(`document.querySelectorAll("[data-ansicht]").length`).then((count) => Math.min(30, Number(count) || 0));
const showView = (page: BrowserPage, at: number) => page.evaluate<string>(`(() => { let name = ""; document.querySelectorAll("[data-ansicht]").forEach((view, i) => { view.hidden = i !== ${at}; if (i === ${at}) name = view.dataset.ansicht; }); return name; })()`);
const resize = (page: BrowserPage, width: number, height: number) => page.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });

/** Grobe Fehler, die sich messen lassen; das Wichtigste zuerst. html mit eingebetteten Bildern. Braucht einen Browser. */
export async function checkDesign(html: string, kind: DesignKind, size?: CanvasSize, signal?: AbortSignal): Promise<Finding[]> {
  const found = await withDesign(html, size?.width ?? (kind === "logo" ? DESKTOP : PHONE), async (page) => {
    if (kind === "app") {
      const all: Finding[] = [];
      const count = await viewCount(page);
      for (let i = 0; i < count; i += 1) {
        const name = await showView(page, i);
        all.push(...(await measure(page, true)).map((one) => ({ ...one, text: `Ansicht ${String(name).slice(0, 40)}: ${one.text}` })));
      }
      return count ? all : measure(page, true);
    }
    const first = await measure(page, kind === "webseite");
    if (kind !== "webseite") return first;
    await resize(page, DESKTOP, 900);
    return [...first, ...(await measure(page, false))];
  }, { settle: MEASURE_MS, signal: patience(signal) });
  found.push(...duplicateIds(html).map((id): Finding => ({ kind: "kennung", text: `Die Kennung id="${id}" kommt mehrmals vor.` })));
  if (kind !== "logo") found.push(...wrongWeekdays(html).map((text): Finding => ({ kind: "datum", text })));
  found.push(...missingPictures(html).map((src): Finding => ({ kind: "bild", text: `Das Bild ${src} gibt es nicht. Nur die genannten Bilder verwenden.` })));
  const texts = new Set<string>();
  return found.filter(({ text }) => !texts.has(text) && texts.add(text)).sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind)).slice(0, MAX_FINDINGS);
}

/** So klein, dass es in jede Anfrage passt: Apps mit den Ansichten nebeneinander, lange Seiten nur mit ihrem Anfang */
export async function screenshotForModel(html: string, kind: DesignKind, size?: CanvasSize, stop?: AbortSignal): Promise<Buffer> {
  const signal = patience(stop);
  const shoot = async (page: BrowserPage, width: number, height: number, scale = Math.min(1, LONGEST / Math.max(width, height))) => {
    const { data } = await page.send<{ data: string }>("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale } });
    return data;
  };
  const contentHeight = async (page: BrowserPage) => Math.ceil((await page.send<{ cssContentSize: { height: number } }>("Page.getLayoutMetrics")).cssContentSize.height);
  if (kind === "app") {
    const views = await withDesign(html, PHONE, async (page) => {
      const shots: string[] = [];
      const count = Math.max(1, Math.min(3, await viewCount(page)));
      for (let i = 0; i < count; i += 1) { await showView(page, i); shots.push(await shoot(page, PHONE, 844, 1)); }
      return shots;
    }, { signal });
    const width = views.length * (PHONE + 20) - 20;
    return withDesign(`<!doctype html><html><body style="margin:0;display:flex;gap:20px;background:#777">${views.map((data) => `<img alt="" width="${PHONE}" height="844" src="data:image/png;base64,${data}">`).join("")}</body></html>`, width, async (page) => Buffer.from(await shoot(page, width, 844), "base64"), { signal });
  }
  if (kind === "logo") return withDesign(`<!doctype html><html><head><style>body{margin:0;background:#fff}svg{display:block;width:800px;height:800px}</style></head><body>${await logoSvg(html, signal)}</body></html>`, 800, async (page) => Buffer.from(await shoot(page, 800, 800), "base64"), { signal });
  return withDesign(html, size?.width ?? DESKTOP, async (page) => Buffer.from(await shoot(page, size?.width ?? DESKTOP, size?.height ?? Math.min(1800, Math.max(400, await contentHeight(page)))), "base64"), { signal });
}
