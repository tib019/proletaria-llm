import { withDesign } from "./capture";
import { FONTS, type FontName } from "./fonts";
import type { DesignKind } from "./store";

export interface DesignStyle {
  /** #rrggbb */
  colors: { grund: string; flaeche: string; text: string; akzent: string };
  fonts: { titel: FontName; text: FontName };
  /** Ecken in Pixeln */
  radius: number;
  /** Name eines Entwurfs der Art „logo“ */
  logo?: string;
}

const COLOR = /^#[0-9a-f]{6}$/i;
const LOGO = /^[a-z0-9][a-z0-9-]{0,48}$/;
const MAX_RADIUS = 64;
const isColor = (value: unknown): value is string => typeof value === "string" && COLOR.test(value);
const isFont = (value: unknown): value is FontName => typeof value === "string" && Object.hasOwn(FONTS, value);

/** Die Werte landen in CSS: Was nicht genau passt, gilt nicht. */
export function parseStyle(data: unknown): DesignStyle | undefined {
  const { colors, fonts, radius, logo } = (data ?? {}) as Partial<DesignStyle>;
  if (!isColor(colors?.grund) || !isColor(colors.flaeche) || !isColor(colors.text) || !isColor(colors.akzent)) return undefined;
  if (!isFont(fonts?.titel) || !isFont(fonts.text) || !Number.isInteger(radius) || radius! < 0 || radius! > MAX_RADIUS) return undefined;
  if (logo !== undefined && (typeof logo !== "string" || !LOGO.test(logo))) return undefined;
  const { grund, flaeche, text, akzent } = colors;
  return { colors: { grund, flaeche, text, akzent }, fonts: { titel: fonts.titel, text: fonts.text }, radius: radius!, ...(logo ? { logo } : {}) };
}

const OWN = /--(?:grund|flaeche|text|akzent|schrift-titel|schrift-text|ecken)\s*:[^;}]*;?/g;

export function styleBlock({ colors, fonts, radius }: DesignStyle): string {
  return `<style data-stil>:root{--grund:${colors.grund};--flaeche:${colors.flaeche};--text:${colors.text};--akzent:${colors.akzent};--schrift-titel:${FONTS[fonts.titel].stack};--schrift-text:${FONTS[fonts.text].stack};--ecken:${radius}px}</style>`;
}

/** Setzt den Block ganz vorn in den Kopf und nimmt jeden anderen weg */
export function withStyle(html: string, style: DesignStyle): string {
  const block = styleBlock(style);
  let css = "";
  // Manchmal steht das ganze CSS des Modells in diesem Block: Weg müssen nur die Werte, die hier festgelegt sind
  const bare = new HTMLRewriter().on("style[data-stil]", {
    element(element) { css = ""; element.removeAttribute("data-stil"); },
    text(chunk) {
      css += chunk.text;
      if (!chunk.lastInTextNode) { chunk.remove(); return; }
      chunk.replace(css.replace(OWN, "").replace(/:root\s*\{\s*\}/g, "").trim(), { html: true });
      css = "";
    }
  }).transform(html).replace(/<style>\s*<\/style>/g, "");
  let done = false;
  const put = (selector: string, where: "prepend" | "before") => {
    if (done) return;
    next = new HTMLRewriter().on(selector, { element(element) { if (!done) { done = true; element[where](block, { html: true }); } } }).transform(next);
  };
  let next = bare;
  put("head", "prepend");
  put("body", "before");
  put("html", "prepend");
  return next;
}

export function stylePrompt(style: DesignStyle, kind: DesignKind, logo?: string): string {
  const { grund, flaeche, text, akzent } = style.colors;
  if (kind === "logo") return `\n\nFarben des Nutzers, nur diese verwenden: ${akzent} als Hauptfarbe, ${text} für Schrift, ${grund} für helle Teile.`;
  return `\n\nStil des Nutzers
- Das Programm setzt diese Variablen selbst in <style data-stil>. Benutze für Farben, Schriften und Ecken nur sie, Abstufungen mit color-mix; lege sie nicht selbst fest und schreibe keinen eigenen Block mit data-stil.
- --grund ${grund} für die Seite, --flaeche ${flaeche} für Karten und Bereiche, --text ${text}, --akzent ${akzent} für die wichtigste Handlung.
- --schrift-titel für Überschriften, --schrift-text für alles andere, --ecken (${style.radius}px) für Knöpfe und Karten.${logo ? `\n- ${logo} ist das Logo des Nutzers: im Kopfbereich als <img> mit Höhe um 40 px, nicht nachzeichnen. Steht der Name schon im Logo, nicht noch einmal daneben schreiben.` : ""}`;
}

const LOOK = String.raw`((logo) => {
  const paint = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const hex = (color) => { paint.clearRect(0, 0, 1, 1); paint.fillStyle = "#000"; paint.fillStyle = color; paint.fillRect(0, 0, 1, 1); const [r, g, b, a] = paint.getImageData(0, 0, 1, 1).data; return a < 255 ? null : "#" + [r, g, b].map((part) => part.toString(16).padStart(2, "0")).join(""); };
  const parts = (color) => [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));
  const light = (color) => { const [r, g, b] = parts(color); return 0.3 * r + 0.59 * g + 0.11 * b; };
  const vivid = (color) => Math.max(...parts(color)) - Math.min(...parts(color));
  const count = new Map();
  const add = (map, key, value) => { if (key) map.set(key, (map.get(key) ?? 0) + value); };
  const most = (map) => [...map].sort((a, b) => b[1] - a[1]).map(([key]) => key);
  const size = (element) => { const box = element.getBoundingClientRect(); return box.width * box.height; };
  const shown = [...document.querySelectorAll("body *")].filter((element) => element.checkVisibility());
  if (logo) {
    for (const element of shown) if (element.ownerSVGElement && element.localName !== "g" && size(element) > 0) { const { fill, stroke } = getComputedStyle(element); const color = fill === "none" ? stroke : fill; if (!/^(none|url)/.test(color)) add(count, hex(color), size(element)); }
    const all = most(count);
    return { grund: "#ffffff", flaeche: "#f4f4f2", text: all.filter((color) => light(color) < 90).sort((a, b) => vivid(a) - vivid(b))[0] ?? "#1c1c1c", akzent: all.filter((color) => vivid(color) > 40)[0] ?? all[0] ?? null };
  }
  const base = hex(getComputedStyle(document.body).backgroundColor) ?? hex(getComputedStyle(document.documentElement).backgroundColor) ?? "#ffffff";
  add(count, base, innerWidth * innerHeight);
  const inks = new Map(), titles = new Map(), bodies = new Map();
  for (const element of shown) {
    const style = getComputedStyle(element);
    const button = element.matches("button,a,[role=button],input[type=submit]");
    if (!button && style.backgroundImage === "none") add(count, hex(style.backgroundColor), size(element));
    const text = [...element.childNodes].filter((node) => node.nodeType === 3).map((node) => node.data.trim()).join("").length;
    if (!text || button) continue;
    add(inks, hex(style.color), text);
    add(/^h[1-3]$/.test(element.localName) ? titles : bodies, style.fontFamily, text);
  }
  const grounds = most(count);
  const buttons = shown.filter((element) => element.matches("button,a,[role=button],input[type=submit]")).map((element) => ({ element, color: hex(getComputedStyle(element).backgroundColor) })).filter(({ color }) => color && !grounds.slice(0, 2).includes(color)).sort((a, b) => size(b.element) - size(a.element));
  const link = shown.find((element) => element.localName === "a");
  return {
    grund: grounds[0], flaeche: grounds[1] ?? null, text: most(inks)[0] ?? null, akzent: buttons[0]?.color ?? (link ? hex(getComputedStyle(link).color) : null),
    titel: most(titles)[0] ?? most(bodies)[0] ?? "", schrift: most(bodies)[0] ?? "", radius: buttons[0] ? parseFloat(getComputedStyle(buttons[0].element).borderTopLeftRadius) || 0 : 8
  };
})`;

function fontOf(family: unknown): FontName {
  const name = String(family ?? "").toLowerCase();
  if (/mono|consolas|courier|menlo/.test(name)) return "schreibmaschine";
  if (/narrow|condensed|impact/.test(name)) return "schmal";
  return /georgia|cambria|times|palatino|garamond|(?<!sans-)serif/.test(name) ? "serif" : "system";
}

/** Ein Vorschlag, gemessen am fertigen Entwurf. Gespeichert wird er erst, wenn der Nutzer es will. */
export async function styleFrom(html: string, kind: DesignKind): Promise<DesignStyle> {
  const seen = ((await withDesign(html, 1280, (page) => page.evaluate<unknown>(`${LOOK}(${kind === "logo"})`))) ?? {}) as Record<string, unknown>;
  const color = (name: string, instead: string) => (isColor(seen[name]) ? seen[name] : instead);
  const text = color("text", "#1c1c1c");
  return {
    colors: { grund: color("grund", "#ffffff"), flaeche: color("flaeche", "#f4f4f2"), text, akzent: color("akzent", text) },
    fonts: { titel: fontOf(seen.titel), text: fontOf(seen.schrift) },
    radius: Math.min(MAX_RADIUS, Math.max(0, Math.round(Number(seen.radius ?? 8)) || 0))
  };
}
