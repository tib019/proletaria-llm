/** Handgriffe auf der Canvas. Sie ändern den Quelltext anhand der Kennung, nie eine Kopie der laufenden Seite. */
export type StyleName =
  | "color" | "background" | "font-size" | "font-weight" | "text-align" | "border-radius" | "padding-block" | "padding-inline"
  | "margin-block-start" | "margin-block-end" | "width" | "height" | "left" | "top" | "fill" | "stroke";
/** Zahl = Pixel, null nimmt die Angabe wieder weg */
export type StyleSet = Partial<Record<StyleName, string | number | null>>;
export type Shape = "text" | "rechteck" | "kreis";
/** wie in SVG: a b c d e f */
export type Matrix = [number, number, number, number, number, number];
export type CanvasOp =
  /** part: das wievielte direkte Textstück des Elements */
  | { op: "text"; id: string; part: number; text: string; /** was dort stand; passt es nicht mehr, wird nichts geändert */ was?: string }
  | { op: "style"; id: string; set: StyleSet }
  | { op: "move"; id: string; next: string; side: "before" | "after" }
  /** nur im Logo: verschiebt oder vergrößert, vor allem, was schon da ist */
  | { op: "transform"; id: string; matrix: Matrix }
  | { op: "duplicate"; id: string }
  /** Bildbeschreibung */
  | { op: "alt"; id: string; text: string }
  | { op: "delete"; id: string }
  | { op: "add"; shape: Shape; left: number; top: number };

/** Nur vom Programm selbst: at ist das gewählte Element. parseOp lässt es nie durch. */
export interface PictureOp { op: "picture"; src: string; width: number; height: number; at?: string }

const ID = /^[1-9]\d{0,8}$/;
const MAX_TEXT = 5000;
const MAX_ALT = 500;
const MAX_PX = 4000;
const SHIFT = 20;
const px = (min: number, max = MAX_PX) => (value: unknown) => typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
const oneOf = (...allowed: unknown[]) => (value: unknown) => allowed.includes(value);
const color = (value: unknown) => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
const VALUES: Record<StyleName, (value: unknown) => boolean> = {
  color, background: (value) => color(value) || value === "transparent",
  "font-size": px(8, 400), "font-weight": oneOf(400, 500, 600, 700, 800), "text-align": oneOf("left", "center", "right"),
  "border-radius": px(0), "padding-block": px(0), "padding-inline": px(0), "margin-block-start": px(-MAX_PX), "margin-block-end": px(-MAX_PX),
  width: px(0), height: px(0), left: px(-MAX_PX), top: px(-MAX_PX),
  fill: (value) => color(value) || value === "none", stroke: (value) => color(value) || value === "none"
};
const isMatrix = (value: unknown): value is Matrix => Array.isArray(value) && value.length === 6
  && value.every((part) => typeof part === "number" && Number.isFinite(part) && Math.abs(part) <= 10_000) && Math.abs(value[0] * value[3] - value[1] * value[2]) > 1e-9;
/** Teile eines Textes: SVG wertet transform an ihnen nicht aus */
const IN_TEXT = new Set(["tspan", "textpath"]);
const DRAWN = new Set(["fill", "stroke", "font-size", "font-weight"]);
const SHAPES: Record<Shape, string> = {
  text: `<p style="position:absolute;left:Xpx;top:Ypx;margin:0;font-size:40px;color:#1c1c1c">Text</p>`,
  rechteck: `<div style="position:absolute;left:Xpx;top:Ypx;width:240px;height:240px;background:#c9d6e2"></div>`,
  kreis: `<div style="position:absolute;left:Xpx;top:Ypx;width:240px;height:240px;background:#c9d6e2;border-radius:50%"></div>`
};

/** Der Rahmen zeigt fremden Code: Was nicht genau passt, gilt nicht. */
export function parseOp(data: unknown): CanvasOp | undefined {
  if (typeof data !== "object" || data === null) return undefined;
  const { op, id, part, text, was, set, next, side, shape, left, top, matrix } = data as Record<string, unknown>;
  if (op === "add") {
    if (typeof shape !== "string" || !Object.hasOwn(SHAPES, shape) || !VALUES.left(left) || !VALUES.top(top)) return undefined;
    return { op, shape: shape as Shape, left: left as number, top: top as number };
  }
  if (typeof id !== "string" || !ID.test(id)) return undefined;
  switch (op) {
    case "delete": case "duplicate": return { op, id };
    case "alt": return typeof text === "string" && text.length <= MAX_ALT ? { op, id, text } : undefined;
    case "transform": return isMatrix(matrix) ? { op, id, matrix } : undefined;
    case "move": return typeof next === "string" && ID.test(next) && (side === "before" || side === "after") ? { op, id, next, side } : undefined;
    case "text": return typeof text === "string" && text.length <= MAX_TEXT && Number.isInteger(part) && (part as number) >= 0 && (was === undefined || (typeof was === "string" && was.length <= MAX_TEXT)) ? { op, id, part: part as number, text, ...(was === undefined ? {} : { was }) } : undefined;
    case "style": {
      if (typeof set !== "object" || set === null) return undefined;
      const entries = Object.entries(set);
      if (entries.length === 0 || !entries.every(([name, value]) => Object.hasOwn(VALUES, name) && (value === null || VALUES[name as StyleName](value)))) return undefined;
      return { op, id, set: Object.fromEntries(entries) as StyleSet };
    }
    default: return undefined;
  }
}

/** Stellen im Quelltext. inner fehlt bei leeren Elementen wie img, end auch bei fehlendem schließendem Tag. */
interface Range { id: string; tag: string; parent: string | null; start: number; end?: number; from?: number; to?: number; view: boolean; area: boolean; /** das Logo selbst */ logo: boolean; /** Teil des Logos */ drawn: boolean }

/** Beginnt eines davon in einem <p>, endet der Absatz für den Browser dort, egal wo </p> steht */
const BLOCKS = new Set("address article aside blockquote center details dialog dir div dl fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr main menu nav ol p pre search section summary table ul".split(" "));
/** Darin beginnt für diese Regel alles neu */
const SCOPES = new Set("button object marquee applet caption td th table svg math".split(" "));

/** Wo jedes gekennzeichnete Element steht. Die Marken sind zufällig, denn der Entwurf könnte feste enthalten. */
function outline(html: string): Map<string, Range> {
  const key = crypto.randomUUID();
  const mark = (kind: string, id: string) => `<!--${key}${kind}${id}-->`;
  const found = new Map<string, Range>();
  const stack: string[] = [];
  const tags = new Map<string, string>();
  const cut = new Set<string>();
  const marked = new HTMLRewriter().on("[data-d]", {
    element(element) {
      const id = element.getAttribute("data-d") ?? "";
      if (!ID.test(id) || found.has(id)) return;
      found.set(id, { id, tag: element.tagName.toLowerCase(), parent: stack.at(-1) ?? null, start: 0, view: element.hasAttribute("data-ansicht"), area: element.hasAttribute("data-flaeche"), logo: element.tagName.toLowerCase() === "svg" && element.hasAttribute("data-logo"), drawn: stack.some((outer) => found.get(outer)!.logo) });
      const tag = element.tagName.toLowerCase();
      tags.set(id, tag);
      if (BLOCKS.has(tag)) for (const outer of stack.toReversed()) {
        if (SCOPES.has(tags.get(outer)!)) break;
        if (tags.get(outer) === "p") { cut.add(outer); break; }
      }
      element.before(mark("a", id), { html: true });
      element.after(mark("d", id), { html: true });
      try {
        element.onEndTag(() => { const at = stack.lastIndexOf(id); if (at >= 0) stack.length = at; });
      } catch { return; /* leeres Element wie br oder img */ }
      if (element.selfClosing) return;
      stack.push(id);
      element.prepend(mark("b", id), { html: true });
      element.append(mark("c", id), { html: true });
    }
  }).transform(html);
  let removed = 0;
  for (const match of marked.matchAll(new RegExp(`<!--${key}([abcd])(\\d+)-->`, "g"))) {
    const range = found.get(match[2])!;
    range[({ a: "start", b: "from", c: "to", d: "end" } as const)[match[1] as "a"]] = match.index - removed;
    removed += match[0].length;
  }
  // Was der Browser als diesen Absatz zeigt, ist nur der Anfang davon: wie bei einem fehlenden Ende nicht raten
  for (const id of cut) found.get(id)!.end = undefined;
  return found;
}

const splice = (html: string, from: number, to: number, text: string) => html.slice(0, from) + text + html.slice(to);
const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** Die gängigen Namen; für alle anderen gibt es im Stil keine Antwort und beim Textvergleich einen Platzhalter */
const NAMES: Record<string, string> = {
  quot: '"', apos: "'", amp: "&", lt: "<", gt: ">", nbsp: "\u00a0", ensp: "\u2002", emsp: "\u2003", thinsp: "\u2009", Tab: "\t", NewLine: "\n",
  auml: "ä", ouml: "ö", uuml: "ü", Auml: "Ä", Ouml: "Ö", Uuml: "Ü", szlig: "ß", eacute: "é", euro: "€", ndash: "–", mdash: "—", hellip: "…", middot: "·", bdquo: "„", ldquo: "“", rdquo: "”", laquo: "«", raquo: "»"
};
const ENTITY = /&(?:#x([\da-f]{1,6})|#(\d{1,7})|([a-z][a-z\d]*));/gi;
/** unknown: was aus Namen wird, die hier niemand kennt */
const decode = (text: string, unknown = (entity: string) => entity) => text.replace(ENTITY, (entity, hex?: string, number?: string, name?: string) => {
  if (name) return Object.hasOwn(NAMES, name) ? NAMES[name] : unknown(entity);
  const point = hex ? Number.parseInt(hex, 16) : Number(number);
  return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : unknown(entity);
});
/** Leerraum am Rand, wie ihn der Browser sieht, also auch als &nbsp; oder &#8194; geschrieben */
function edges(piece: string): [number, number] {
  const parts = piece.match(/&[#\w]+;|[\s\S]/g) ?? [];
  const blank = (part: string) => /^\s$/.test(decode(part));
  const first = parts.findIndex((part) => !blank(part));
  if (first < 0) return [piece.length, piece.length];
  return [parts.slice(0, first).join("").length, parts.slice(0, parts.findLastIndex((part) => !blank(part)) + 1).join("").length];
}
const HOLE = "\u0000";
/** Ist das noch der Text, den der Browser gezeigt hat? */
function matches(source: string, shown: string): boolean {
  const pattern = decode(source, () => HOLE).replace(/\s+/g, " ").trim().split(HOLE).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[\\s\\S]{1,2}");
  return new RegExp(`^${pattern}$`).test(shown.replace(/\s+/g, " ").trim());
}
const SEPARATOR = /<!--[\s\S]*?-->|<(script|style|template|noscript)\b[\s\S]*?<\/\1\s*>|<[a-z/!?][^>]*>/gi;

function setText(html: string, target: Required<Range>, children: Range[], part: number, text: string, was?: string): string {
  let count = 0;
  // Zwischen den Kindelementen stehen die eigenen Textstücke
  let at = target.from;
  for (const child of [...children, undefined]) {
    const gap = html.slice(at, child?.start ?? target.to);
    let inside = 0;
    for (const separator of [...gap.matchAll(SEPARATOR), undefined]) {
      const piece = gap.slice(inside, separator?.index ?? gap.length);
      const [from, to] = edges(piece);
      if (from < to) {
        if (count === part) {
          const start = at + inside;
          if (was !== undefined && !matches(piece, was)) throw new Error("Der Text wurde inzwischen geändert.");
          return splice(html, start + from, start + to, escape(text.replace(/\s*[\r\n]+\s*/g, " ").trim()));
        }
        count += 1;
      }
      inside = separator ? separator.index + separator[0].length : gap.length;
    }
    if (child) at = child.end ?? target.to;
  }
  throw new Error("Den Text gibt es nicht mehr.");
}

/** Teilt an Strichpunkten, aber nicht in Anführungszeichen und Klammern */
function declarations(style: string): Array<[string, string]> {
  const parts: string[] = [""];
  let quote = "";
  let depth = 0;
  for (let i = 0; i < style.length; i += 1) {
    const c = style[i];
    if (c === "\\") { parts[parts.length - 1] += c + (style[i += 1] ?? ""); continue; }
    if (quote) { if (c === quote) quote = ""; }
    else if (c === '"' || c === "'") quote = c;
    else if (c === "(") depth += 1;
    else if (c === ")") depth = Math.max(0, depth - 1);
    else if (c === ";" && depth === 0) { parts.push(""); continue; }
    parts[parts.length - 1] += c;
  }
  return parts.flatMap((part) => {
    const colon = part.indexOf(":");
    return colon > 0 && part.slice(colon + 1).trim() ? [[part.slice(0, colon).trim(), part.slice(colon + 1).trim()] as [string, string]] : [];
  });
}

const readStyle = (value: string) => decode(value, () => { throw new Error("Der Stil hier enthält ungewöhnliche Sonderzeichen. Lass das den Agenten ändern."); });

function setStyle(html: string, id: string, set: StyleSet): string {
  let done = false;
  return new HTMLRewriter().on(`[data-d="${id}"]`, {
    element(element) {
      if (done) return;
      done = true;
      let list = declarations(readStyle(element.getAttribute("style") ?? ""));
      const drop = (test: (name: string, value: string) => boolean) => { list = list.filter(([name, value]) => !test(name.toLowerCase(), value)); };
      for (const [name, value] of Object.entries(set)) {
        // Ein Verlauf in background-image läge sonst über der neuen Farbe
        drop((old) => old === name || (name === "background" && old.startsWith("background-")));
        if (name === "width") drop((old, was) => old === "max-width" && was === "100%");
        if (value === null || value === undefined) continue;
        list.push([name, typeof value === "number" && name !== "font-weight" ? `${value}px` : String(value)]);
        // Von Hand breit gezogen darf es am Handy trotzdem nicht überstehen
        if (name === "width" && !list.some(([old]) => old.toLowerCase() === "max-width")) list.push(["max-width", "100%"]);
      }
      if (list.length) element.setAttribute("style", list.map(([name, value]) => `${name}:${value}`).join(";").replace(/&/g, "&amp;"));
      else element.removeAttribute("style");
    }
  }).transform(html);
}

/** Im Logo gelten Attribute: So liest und ändert sie auch der Agent */
function setDrawn(html: string, id: string, set: StyleSet): string {
  let done = false;
  return new HTMLRewriter().on(`[data-d="${id}"]`, {
    element(element) {
      if (done) return;
      done = true;
      const style = element.getAttribute("style");
      const old = declarations(readStyle(style ?? ""));
      const rest = old.filter(([name]) => !Object.hasOwn(set, name.toLowerCase()));
      if (rest.length < old.length) { if (rest.length) element.setAttribute("style", rest.map(([name, value]) => `${name}:${value}`).join(";").replace(/&/g, "&amp;")); else element.removeAttribute("style"); }
      for (const [name, value] of Object.entries(set)) if (value === null || value === undefined) element.removeAttribute(name); else element.setAttribute(name, String(value));
    }
  }).transform(html);
}

const NUMBER = String.raw`\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)\s*`;
const FIRST_MATRIX = new RegExp(`^\\s*matrix\\(${Array(6).fill(NUMBER).join("[\\s,]?")}\\)`, "i");
const tidy = (value: number, digits: number) => Number(value.toFixed(digits)) + 0;

function setTransform(html: string, id: string, m: Matrix): string {
  let done = false;
  return new HTMLRewriter().on(`[data-d="${id}"]`, {
    element(element) {
      if (done) return;
      done = true;
      // Im Stil stächen diese Angaben das Attribut aus, und es bewegte sich nichts
      if (declarations(readStyle(element.getAttribute("style") ?? "")).some(([name]) => /^(transform|translate|scale|rotate)/i.test(name))) throw new Error("Dieses Teil ist im Stil verschoben. Lass das den Agenten ändern.");
      const old = (element.getAttribute("transform") ?? "").trim();
      const first = FIRST_MATRIX.exec(old);
      const [a, b, c, d, e, f] = first ? first.slice(1).map(Number) : [1, 0, 0, 1, 0, 0];
      // Mit der vorhandenen ausmultipliziert, sonst wüchse die Angabe mit jedem Zug
      const next = [m[0] * a + m[2] * b, m[1] * a + m[3] * b, m[0] * c + m[2] * d, m[1] * c + m[3] * d, m[0] * e + m[2] * f + m[4], m[1] * e + m[3] * f + m[5]];
      const matrix = `matrix(${next.map((value, i) => tidy(value, i < 4 ? 5 : 3)).join(" ")})`;
      element.setAttribute("transform", [matrix, old.slice(first?.[0].length ?? 0).trim()].filter(Boolean).join(" "));
    }
  }).transform(html);
}

/** Eine Kopie auf der Fläche liegt sonst unsichtbar genau auf dem Original */
function shifted(source: string, id: string): string {
  let style = "";
  new HTMLRewriter().on(`[data-d="${id}"]`, { element(element) { style ||= element.getAttribute("style") ?? ""; } }).transform(source);
  const now = new Map(declarations(readStyle(style)).map(([name, value]) => [name.toLowerCase(), /^-?[\d.]+px$/.test(value) ? Math.round(Number.parseFloat(value)) : undefined]));
  const [left, top] = [now.get("left"), now.get("top")];
  return left === undefined || top === undefined ? source : setStyle(source, id, { left: left + SHIFT, top: top + SHIFT });
}

function change(html: string, id: string, use: (element: HTMLRewriterTypes.Element) => void): string {
  let done = false;
  return new HTMLRewriter().on(`[data-d="${id}"]`, { element(element) { if (!done) { done = true; use(element); } } }).transform(html);
}

/** Dahinter dürfte kein Bild stehen, darin schon */
const HOLDERS = new Set(["li", "td", "th", "dd", "dt"]);
const TABLE = new Set(["tr", "tbody", "thead", "tfoot", "caption", "colgroup", "col"]);

function setPicture(html: string, all: Map<string, Range>, { src, width, height, at }: PictureOp): string {
  const ranges = [...all.values()];
  if (ranges.some((range) => range.logo)) throw new Error("In ein Logo gehört kein Foto.");
  let target = at === undefined ? undefined : all.get(at);
  if (at !== undefined && !target) throw new Error("Das gewählte Element gibt es nicht mehr.");
  if (target?.tag === "img") return change(html, target.id, (element) => {
    element.setAttribute("src", src);
    for (const name of ["srcset", "sizes", "width", "height"]) if (element.hasAttribute(name)) element.removeAttribute(name);
    const style = declarations(readStyle(element.getAttribute("style") ?? ""));
    if (!style.some(([name]) => name.toLowerCase() === "object-fit")) element.setAttribute("style", [...style, ["object-fit", "cover"]].map(([name, value]) => `${name}:${value}`).join(";").replace(/&/g, "&amp;"));
  });
  const put = (where: number | undefined, style: string) => {
    if (where === undefined) throw new Error("Hier fehlt im Quelltext ein schließendes Tag. Lass das den Agenten richten.");
    return splice(html, where, where, `<img src="${src}" alt="" style="${style}">`);
  };
  const area = ranges.find((range) => range.area);
  if (area) {
    let style = "";
    change(html, area.id, (element) => { style = element.getAttribute("style") ?? ""; });
    const side = (name: string) => Number.parseFloat(declarations(readStyle(style)).find(([own]) => own.toLowerCase() === name)?.[1] ?? "") || 1000;
    const [w, h] = [side("width"), side("height")];
    const scale = Math.min(w / 2 / width, h / 2 / height);
    const [own, tall] = [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
    return put(area.to, `position:absolute;left:${Math.round((w - own) / 2)}px;top:${Math.round((h - tall) / 2)}px;width:${own}px;height:${tall}px`);
  }
  const flow = "display:block;max-width:100%;height:auto";
  // In einer Grafik und zwischen Tabellenzeilen zeigte der Browser es nicht oder woanders
  for (let outer = target; outer; outer = outer.parent === null ? undefined : all.get(outer.parent)) if (outer.tag === "svg" || (outer.tag === "table" && TABLE.has(target!.tag))) target = outer;
  if (!target) {
    if (ranges.some((range) => range.view)) throw new Error("Klick erst an, wohin das Bild soll.");
    const main = ranges.find((range) => range.tag === "main" && range.to !== undefined);
    const end = html.toLowerCase().lastIndexOf("</body");
    return put(main?.to ?? (end < 0 ? undefined : end), flow);
  }
  return put(target.view || target.tag === "main" || HOLDERS.has(target.tag) ? target.to : target.end, flow);
}

/** Alles außerhalb der betroffenen Stelle bleibt Zeichen für Zeichen. Geht es nicht, kommt ein Error mit dem Grund. */
export function applyOp(html: string, op: CanvasOp | PictureOp): string {
  const all = outline(html);
  if (op.op === "picture") return setPicture(html, all, op);
  if (op.op === "alt") {
    if (all.get(op.id)?.tag !== "img") throw new Error("Eine Beschreibung gibt es nur bei einem Bild.");
    return change(html, op.id, (element) => element.setAttribute("alt", op.text.replace(/\s+/g, " ").trim().replace(/&/g, "&amp;")));
  }
  if (op.op === "add") {
    const area = [...all.values()].find((range) => range.area);
    if (area?.to === undefined) throw new Error("Neue Elemente gibt es nur auf einer Canvas.");
    let { left, top } = op;
    // Genau übereinander sähe man das Neue nicht
    while (html.includes(`left:${left}px;top:${top}px`)) { left += SHIFT; top += SHIFT; }
    return splice(html, area.to, area.to, `${SHAPES[op.shape].replace("Xpx", `${left}px`).replace("Ypx", `${top}px`)}\n`);
  }
  const whole = (id: string): Required<Range> => {
    const range = all.get(id);
    if (!range) throw new Error("Das Element gibt es nicht mehr.");
    if (range.end === undefined) throw new Error("Hier fehlt im Quelltext ein schließendes Tag. Lass das den Agenten richten.");
    return { from: range.end, to: range.end, ...range } as Required<Range>;
  };
  if (op.op === "style") {
    const target = all.get(op.id);
    if (!target) throw new Error("Das Element gibt es nicht mehr.");
    if (target.logo || target.drawn || "fill" in op.set || "stroke" in op.set) {
      if (!target.drawn || !Object.keys(op.set).every((name) => DRAWN.has(name))) throw new Error("Das geht nur bei Teilen im Logo, und dort nur Farben und Schrift.");
      return setDrawn(html, op.id, op.set);
    }
    if (target.area && ["width", "height", "left", "top"].some((name) => name in op.set)) throw new Error("Die Fläche selbst behält ihre Größe.");
    return setStyle(html, op.id, op.set);
  }
  const target = whole(op.id);
  if (op.op === "text") return setText(html, target, [...all.values()].filter((range) => range.parent === op.id).sort((a, b) => a.start - b.start), op.part, op.text, op.was);
  if (target.logo) throw new Error("Das Logo selbst bleibt, wie es ist. Ändern lassen sich seine Teile.");
  if (op.op === "transform") {
    if (!target.drawn) throw new Error("Das geht nur bei Teilen im Logo.");
    if (IN_TEXT.has(target.tag)) throw new Error("Verschieben lässt sich nur der ganze Text.");
    return setTransform(html, op.id, op.matrix);
  }
  if (target.area) throw new Error("Die Fläche selbst bleibt, wie sie ist.");
  if (op.op === "move") {
    const next = whole(op.next);
    if (target.parent !== next.parent) throw new Error("Verschieben geht nur innerhalb desselben Bereichs.");
    const siblings = [...all.values()].filter((range) => range.parent === target.parent).sort((a, b) => a.start - b.start);
    const order = siblings.filter((range) => range.id !== op.id);
    if (op.id === op.next) return html;
    order.splice(order.findIndex((range) => range.id === op.next) + (op.side === "after" ? 1 : 0), 0, target);
    const first = order.findIndex((range, i) => range.id !== siblings[i].id);
    if (first < 0) return html;
    const last = order.findLastIndex((range, i) => range.id !== siblings[i].id);
    // Nur die Elemente tauschen die Plätze, Leerzeichen und Zeilen dazwischen bleiben stehen
    let text = "";
    for (let i = first; i <= last; i += 1) {
      const moved = whole(order[i].id);
      text += html.slice(moved.start, moved.end) + (i < last ? html.slice(whole(siblings[i].id).end, siblings[i + 1].start) : "");
    }
    return splice(html, siblings[first].start, whole(siblings[last].id).end, text);
  }
  if (target.view) throw new Error("Ansichten ändert der Agent.");
  const space = html.slice(0, target.start).match(/\s*$/)![0];
  if (op.op === "delete") return splice(html, target.start - (/^\s/.test(html.slice(target.end)) ? space.length : 0), target.end, "");
  const source = html.slice(target.start, target.end);
  // Kennungen vergibt die Ablage neu; doppelte id-Namen wären ungültig
  const copy = new HTMLRewriter().on("*", { element(element) { for (const name of ["data-d", "id"]) if (element.hasAttribute(name)) element.removeAttribute(name); } }).transform(target.drawn && IN_TEXT.has(target.tag) ? source : target.drawn ? setTransform(source, op.id, [1, 0, 0, 1, SHIFT, SHIFT]) : target.parent !== null && all.get(target.parent)?.area ? shifted(source, op.id) : source);
  return splice(html, target.end, target.end, space + copy);
}
