/** Handgriffe auf der Canvas. Sie ändern den Quelltext anhand der Kennung, nie eine Kopie der laufenden Seite. */
export type StyleName =
  | "color" | "background" | "font-size" | "font-weight" | "text-align" | "border-radius" | "padding-block" | "padding-inline"
  | "margin-block-start" | "margin-block-end" | "width" | "height" | "left" | "top";
/** Zahl = Pixel, null nimmt die Angabe wieder weg */
export type StyleSet = Partial<Record<StyleName, string | number | null>>;
export type Shape = "text" | "rechteck" | "kreis";
export type CanvasOp =
  /** part: das wievielte direkte Textstück des Elements */
  | { op: "text"; id: string; part: number; text: string }
  | { op: "style"; id: string; set: StyleSet }
  | { op: "move"; id: string; next: string; side: "before" | "after" }
  | { op: "duplicate"; id: string }
  | { op: "delete"; id: string }
  | { op: "add"; shape: Shape; left: number; top: number };

const ID = /^[1-9]\d{0,8}$/;
const MAX_TEXT = 5000;
const MAX_PX = 4000;
const SHIFT = 20;
const px = (min: number, max = MAX_PX) => (value: unknown) => typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
const oneOf = (...allowed: unknown[]) => (value: unknown) => allowed.includes(value);
const color = (value: unknown) => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
const VALUES: Record<StyleName, (value: unknown) => boolean> = {
  color, background: (value) => color(value) || value === "transparent",
  "font-size": px(8, 400), "font-weight": oneOf(400, 500, 600, 700, 800), "text-align": oneOf("left", "center", "right"),
  "border-radius": px(0), "padding-block": px(0), "padding-inline": px(0), "margin-block-start": px(-MAX_PX), "margin-block-end": px(-MAX_PX),
  width: px(0), height: px(0), left: px(-MAX_PX), top: px(-MAX_PX)
};
const SHAPES: Record<Shape, string> = {
  text: `<p style="position:absolute;left:Xpx;top:Ypx;margin:0;font-size:40px;color:#1c1c1c">Text</p>`,
  rechteck: `<div style="position:absolute;left:Xpx;top:Ypx;width:240px;height:240px;background:#c9d6e2"></div>`,
  kreis: `<div style="position:absolute;left:Xpx;top:Ypx;width:240px;height:240px;background:#c9d6e2;border-radius:50%"></div>`
};

/** Der Rahmen zeigt fremden Code: Was nicht genau passt, gilt nicht. */
export function parseOp(data: unknown): CanvasOp | undefined {
  if (typeof data !== "object" || data === null) return undefined;
  const { op, id, part, text, set, next, side, shape, left, top } = data as Record<string, unknown>;
  if (op === "add") {
    if (typeof shape !== "string" || !Object.hasOwn(SHAPES, shape) || !VALUES.left(left) || !VALUES.top(top)) return undefined;
    return { op, shape: shape as Shape, left: left as number, top: top as number };
  }
  if (typeof id !== "string" || !ID.test(id)) return undefined;
  switch (op) {
    case "delete": case "duplicate": return { op, id };
    case "move": return typeof next === "string" && ID.test(next) && (side === "before" || side === "after") ? { op, id, next, side } : undefined;
    case "text": return typeof text === "string" && text.length <= MAX_TEXT && Number.isInteger(part) && (part as number) >= 0 ? { op, id, part: part as number, text } : undefined;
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
interface Range { id: string; parent: string | null; start: number; end?: number; from?: number; to?: number; view: boolean; area: boolean }

/** Wo jedes gekennzeichnete Element steht. Die Marken sind zufällig, denn der Entwurf könnte feste enthalten. */
function outline(html: string): Map<string, Range> {
  const key = crypto.randomUUID();
  const mark = (kind: string, id: string) => `<!--${key}${kind}${id}-->`;
  const found = new Map<string, Range>();
  const stack: string[] = [];
  const marked = new HTMLRewriter().on("[data-d]", {
    element(element) {
      const id = element.getAttribute("data-d") ?? "";
      if (!ID.test(id) || found.has(id)) return;
      found.set(id, { id, parent: stack.at(-1) ?? null, start: 0, view: element.hasAttribute("data-ansicht"), area: element.hasAttribute("data-flaeche") });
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
  return found;
}

const splice = (html: string, from: number, to: number, text: string) => html.slice(0, from) + text + html.slice(to);
const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** Was der Browser als Leerraum sieht, auch geschützte Leerzeichen */
const EDGE = /^(?:\s|&nbsp;|&#160;)*|(?:\s|&nbsp;|&#160;)*$/g;
const SEPARATOR = /<!--[\s\S]*?-->|<(script|style|template|noscript)\b[\s\S]*?<\/\1\s*>|<[a-z/!?][^>]*>/gi;

function setText(html: string, target: Required<Range>, children: Range[], part: number, text: string): string {
  let count = 0;
  // Zwischen den Kindelementen stehen die eigenen Textstücke
  let at = target.from;
  for (const child of [...children, undefined]) {
    const gap = html.slice(at, child?.start ?? target.to);
    let inside = 0;
    for (const separator of [...gap.matchAll(SEPARATOR), undefined]) {
      const piece = gap.slice(inside, separator?.index ?? gap.length);
      const [lead, trail] = [piece.match(/^(?:\s|&nbsp;|&#160;)*/)![0], piece.match(/(?:\s|&nbsp;|&#160;)*$/)![0]];
      if (piece.replace(EDGE, "")) {
        if (count === part) {
          const start = at + inside;
          return splice(html, start + lead.length, start + piece.length - trail.length, escape(text.replace(/\s*[\r\n]+\s*/g, " ").trim()));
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

const decode = (value: string) => value.replace(/&(?:quot|#34);/g, '"').replace(/&(?:apos|#39);/g, "'").replace(/&amp;/g, "&");

function setStyle(html: string, id: string, set: StyleSet): string {
  let done = false;
  return new HTMLRewriter().on(`[data-d="${id}"]`, {
    element(element) {
      if (done) return;
      done = true;
      let list = declarations(decode(element.getAttribute("style") ?? ""));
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

/** Eine Kopie auf der Fläche liegt sonst unsichtbar genau auf dem Original */
function shifted(source: string, id: string): string {
  let style = "";
  new HTMLRewriter().on(`[data-d="${id}"]`, { element(element) { style ||= element.getAttribute("style") ?? ""; } }).transform(source);
  const now = new Map(declarations(decode(style)).map(([name, value]) => [name.toLowerCase(), /^-?[\d.]+px$/.test(value) ? Math.round(Number.parseFloat(value)) : undefined]));
  const [left, top] = [now.get("left"), now.get("top")];
  return left === undefined || top === undefined ? source : setStyle(source, id, { left: left + SHIFT, top: top + SHIFT });
}

/** Alles außerhalb der betroffenen Stelle bleibt Zeichen für Zeichen. Geht es nicht, kommt ein Error mit dem Grund. */
export function applyOp(html: string, op: CanvasOp): string {
  const all = outline(html);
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
    if (target.area && ["width", "height", "left", "top"].some((name) => name in op.set)) throw new Error("Die Fläche selbst behält ihre Größe.");
    return setStyle(html, op.id, op.set);
  }
  const target = whole(op.id);
  if (op.op === "text") return setText(html, target, [...all.values()].filter((range) => range.parent === op.id).sort((a, b) => a.start - b.start), op.part, op.text);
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
  // Kennungen vergibt die Ablage neu; doppelte id-Namen wären ungültig
  const copy = new HTMLRewriter().on("*", { element(element) { for (const name of ["data-d", "id"]) if (element.hasAttribute(name)) element.removeAttribute(name); } }).transform(target.parent !== null && all.get(target.parent)?.area ? shifted(html.slice(target.start, target.end), op.id) : html.slice(target.start, target.end));
  return splice(html, target.end, target.end, space + copy);
}
