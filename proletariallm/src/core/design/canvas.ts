import type { CanvasOp } from "./ops";

/** Berechnete Werte des gewählten Elements, Längen in Pixeln */
export interface Inspect {
  color: string;
  /** null: durchsichtig oder ein Bild */
  background: string | null;
  fontSize: number; fontWeight: number; align: "left" | "center" | "right";
  radius: number; paddingBlock: number; paddingInline: number; marginStart: number; marginEnd: number;
  width: number; height: number; left: number; top: number;
  /** eigene Textstücke, ohne die der Kindelemente */
  parts: string[];
  /** Nachbarn, an denen es vorbeigeschoben werden kann */
  before: string | null; after: string | null;
  /** Bei Elementen im Fließtext wirkt eine Breite nicht */
  sizable: boolean;
  picture: boolean;
  /** Bildbeschreibung; null: kein Bild */
  alt: string | null;
  /** Ansicht oder Fläche: bleibt an ihrem Platz */
  fixed: boolean;
  /** im Logo: was für ein Teil es ist */
  svg: "logo" | "gruppe" | "form" | "text" | null;
  /** null: keine oder ein Muster */
  fill: string | null; stroke: string | null;
}

/** Nachrichten aus der Vorschau. Sie gelten als nicht vertrauenswürdig und werden beim Empfänger geprüft. */
export type CanvasMessage =
  /** views: Namen der Ansichten einer App */
  | { type: "canvas"; event: "ready"; views: string[] }
  | { type: "canvas"; event: "select"; id: string | null; label: string; inspect: Inspect | null }
  | { type: "canvas"; event: "op"; op: CanvasOp }
  | { type: "canvas"; event: "step"; direction: "undo" | "redo" }
  /** nach restore steht alles an seinem Platz */
  | { type: "canvas"; event: "settled" }
  /** Antwort auf release: Niemand tippt oder zieht hier gerade */
  | { type: "canvas"; event: "released" }
  | { type: "canvas"; event: "scroll"; top: number };
export type CanvasCommand =
  /** nach dem Neuladen: Ansicht, Stelle und Auswahl wiederherstellen. scale: Verkleinerung des Rahmens; free: Elemente liegen frei */
  | { type: "restore"; id: string | null; top: number; view: string | null; scale: number; free: boolean }
  | { type: "select"; id: string | null }
  /** Ein neuer Stand steht bereit; geantwortet wird, sobald hier nichts mehr verloren geht */
  | { type: "release" }
  /** nur ansehen, etwa solange das Farbfeld offen ist; ein leeres set nimmt es zurück */
  | { type: "try"; id: string; set: Record<string, string> }
  | { type: "scale"; scale: number }
  | { type: "view"; view: string };

export const CANVAS_STYLE = "[data-canvas-wahl]{outline:2px solid #b3261e!important;outline-offset:2px!important}[data-d]:hover{outline:1px dashed #b3261e;outline-offset:2px}svg[data-logo][data-d],svg[data-logo] [data-d]{outline:none!important}*{cursor:default!important}canvas-text{cursor:text!important;user-select:text!important;outline:none!important}";

/** Läuft als einziges Skript im Rahmen, solange bearbeitet wird. Der Entwurf selbst ruht. */
export const CANVAS_SCRIPT = String.raw`(() => {
  const names = { a: "Link", button: "Knopf", h1: "Überschrift", h2: "Überschrift", h3: "Überschrift", h4: "Überschrift", p: "Absatz", img: "Bild", svg: "Grafik", input: "Eingabefeld", textarea: "Eingabefeld", select: "Auswahlfeld", label: "Beschriftung", ul: "Liste", ol: "Liste", li: "Listenpunkt", nav: "Navigation", header: "Kopfbereich", footer: "Fußbereich", main: "Hauptbereich", section: "Abschnitt", article: "Beitrag", form: "Formular", table: "Tabelle", g: "Gruppe", path: "Form", polygon: "Form", rect: "Rechteck", circle: "Kreis", ellipse: "Ellipse", line: "Linie", text: "Text", tspan: "Text" };
  const groups = new Set(["ul", "ol", "nav", "header", "footer", "main", "section", "article", "form", "table", "div", "svg"]);
  const tryable = new Set(["color", "background", "font-size", "font-weight", "text-align", "border-radius", "padding-block", "padding-inline", "margin-block-start", "margin-block-end", "width", "height", "left", "top", "fill", "stroke"]);
  const post = (message) => parent.postMessage({ type: "canvas", ...message }, "*");
  const idOf = (element) => element?.getAttribute("data-d") ?? null;
  const byId = (id) => [...document.querySelectorAll("[data-d]")].find((element) => idOf(element) === id) ?? null;
  const visible = (element) => element.getClientRects().length > 0;
  const quiet = (event) => { event.preventDefault(); event.stopImmediatePropagation(); };
  let chosen = null, free = false, scale = 1, drag = null, editing = null, dragged = false;
  let pressed = false, restUntil = 0, leaving = 0, tried = null;
  const rest = (ms) => { restUntil = Math.max(restUntil, performance.now() + ms); };
  // Nur Leerraum aus dem Quelltext fällt zusammen, geschützte Leerzeichen bleiben
  const flat = (text) => text.replace(/[ \t\r\n\f]+/g, " ").trim();

  // ---- Auswahl und ihre Werte
  const texts = (element) => ["input", "textarea", "select"].includes(element.localName) ? [] : [...element.childNodes].filter((node) => node.nodeType === 3 && node.data.trim());
  const label = (element) => {
    const tag = element.localName;
    if (element.hasAttribute("data-flaeche")) return "Fläche";
    if (element === board()) return "Logo";
    const text = groups.has(tag) ? "" : (element.textContent || element.getAttribute("placeholder") || element.getAttribute("alt") || "").replace(/\s+/g, " ").trim();
    return ((names[tag] || "Element") + " " + text).trim().slice(0, 60);
  };
  const paint = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const hex = (color) => {
    paint.clearRect(0, 0, 1, 1);
    paint.fillStyle = "#000";
    paint.fillStyle = color;
    paint.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = paint.getImageData(0, 0, 1, 1).data;
    return a === 0 ? null : "#" + [r, g, b].map((part) => part.toString(16).padStart(2, "0")).join("");
  };
  const siblings = (element) => [...(element.parentElement?.children ?? [])].filter((other) => idOf(other) && !other.hasAttribute("data-ansicht") && visible(other));
  const fixed = (element) => element.hasAttribute("data-flaeche") || element.hasAttribute("data-ansicht") || element === board();
  // ---- Im Logo liegt alles frei. Verschoben wird über transform, in den Einheiten der Zeichnung
  const board = () => document.querySelector("svg[data-logo][data-d]");
  const drawn = (element) => Boolean(element?.ownerSVGElement && board()?.contains(element));
  // Ein Klick meint die ganze Gruppe; ist etwas darin gewählt, bleibt man auf dessen Ebene
  const pick = (target) => {
    let element = target.closest?.("[data-d]") ?? null;
    if (!drawn(element)) return element;
    const level = drawn(chosen) && chosen.parentElement.contains(element) ? chosen.parentElement : board();
    while (element.parentElement !== level && drawn(element.parentElement)) element = element.parentElement;
    return element;
  };
  const colorOf = (value) => (/^(none|url|context)/.test(value) ? null : hex(value));
  const kind = (element) => element === board() ? "logo" : !drawn(element) ? null : element.localName === "g" ? "gruppe" : ["text", "tspan"].includes(element.localName) ? "text" : "form";
  const inSvg = (element) => Boolean(element.ownerSVGElement);
  const picture = (element) => ["img", "svg", "video"].includes(element.localName);
  const sizable = (element) => !fixed(element) && !inSvg(element) && (picture(element) || !["inline", "contents"].includes(getComputedStyle(element).display));
  const inspect = (element) => {
    const style = getComputedStyle(element);
    const box = element.getBoundingClientRect();
    const px = (value) => Math.round(parseFloat(value) || 0);
    const near = fixed(element) ? [] : siblings(element);
    const at = near.indexOf(element);
    return {
      color: hex(style.color) ?? "#000000", background: style.backgroundImage === "none" ? hex(style.backgroundColor) : null,
      fontSize: px(style.fontSize), fontWeight: px(style.fontWeight),
      align: /right|end/.test(style.textAlign) ? "right" : /center/.test(style.textAlign) ? "center" : "left",
      radius: style.borderTopLeftRadius.endsWith("%") ? Math.round(box.width * parseFloat(style.borderTopLeftRadius) / 100) : px(style.borderTopLeftRadius),
      paddingBlock: px(style.paddingTop), paddingInline: px(style.paddingLeft), marginStart: px(style.marginTop), marginEnd: px(style.marginBottom),
      width: px(style.width) || Math.round(box.width), height: px(style.height) || Math.round(box.height),
      left: px(style.left), top: px(style.top),
      parts: texts(element).slice(0, 40).map((node) => flat(node.data).slice(0, 5000)),
      before: idOf(near[at - 1]), after: at < 0 ? null : idOf(near[at + 1]), sizable: sizable(element), picture: picture(element), fixed: fixed(element), alt: element.localName === "img" ? (element.getAttribute("alt") ?? "").slice(0, 500) : null,
      svg: kind(element), fill: drawn(element) ? colorOf(style.fill) : null, stroke: drawn(element) ? colorOf(style.stroke) : null
    };
  };
  const report = () => post({ event: "select", id: idOf(chosen), label: chosen ? label(chosen) : "", inspect: chosen ? inspect(chosen) : null });
  const choose = (element, tell = true) => {
    chosen?.removeAttribute("data-canvas-wahl");
    chosen = element;
    tried = null;
    chosen?.setAttribute("data-canvas-wahl", "");
    place();
    if (tell) report();
  };

  // ---- Griffe und Linien. Sie liegen in einem eigenen Schatten, damit der Entwurf sie weder gestaltet noch enthält
  const host = document.createElement("canvas-griffe");
  for (const [name, value] of [["all", "initial"], ["position", "fixed"], ["inset", "0"], ["display", "block"], ["pointer-events", "none"], ["z-index", "2147483647"]]) host.style.setProperty(name, value, "important");
  const shadow = host.attachShadow({ mode: "closed" });
  shadow.innerHTML = '<style>i{position:absolute;box-sizing:border-box;display:none}.g{pointer-events:auto;touch-action:none;background:#fff;border:2px solid #b3261e;border-radius:3px}.l{background:#b3261e}.h{background:#1a73e8}.r{border:2px solid #b3261e}input{position:absolute;box-sizing:border-box;pointer-events:auto;border:2px solid #b3261e;border-radius:4px;padding:0 6px;background:#fff;color:#1c1c1c;font-family:system-ui;text-align:center}</style><i class="g" data-x="1"></i><i class="g" data-y="1"></i><i class="g" data-x="1" data-y="1"></i><i class="l"></i><i class="h"></i><i class="h"></i><i class="r"></i>';
  const [gripX, gripY, gripXY, line, guideX, guideY, ring] = shadow.querySelectorAll("i");
  gripX.style.cursor = "ew-resize"; gripY.style.cursor = "ns-resize"; gripXY.style.cursor = "nwse-resize";
  const draw = (mark, box) => { mark.style.display = box ? "block" : "none"; if (box) for (const [name, value] of Object.entries(box)) mark.style[name] = value + "px"; };
  const place = () => {
    const part = chosen && !editing && visible(chosen) && drawn(chosen);
    const show = chosen && !editing && visible(chosen) && (part || sizable(chosen));
    const size = 12 / scale;
    const box = show && chosen.getBoundingClientRect();
    const at = (x, y) => ({ left: x - size / 2, top: y - size / 2, width: size, height: size });
    const both = show && !part && (free || picture(chosen));
    const gap = 3 / scale;
    ring.style.borderWidth = 2 / scale + "px";
    draw(ring, part && { left: box.left - gap, top: box.top - gap, width: box.width + 2 * gap, height: box.height + 2 * gap });
    draw(gripX, show && !part && at(box.right, box.top + box.height / 2));
    draw(gripY, both && at(box.left + box.width / 2, box.bottom));
    draw(gripXY, (both || part) && at(box.right, box.bottom));
  };

  // ---- Text direkt im Entwurf tippen
  const stopEditing = (keep) => {
    if (!editing) return;
    const { field, node, owner, part, old } = editing;
    editing = null;
    rest(250);
    const text = flat(field.value ?? field.textContent);
    const changed = keep && text !== "" && text !== flat(old);
    node.data = changed ? old.match(/^\s*/)[0] + text + old.match(/\s*$/)[0] : old;
    if (field.value === undefined) field.replaceWith(node); else field.remove();
    place();
    if (changed) post({ event: "op", op: { op: "text", id: idOf(owner), part, was: flat(old), text: text.slice(0, 5000) } });
  };
  // In einer Zeichnung lässt sich nicht tippen; das Feld liegt darüber
  const editDrawn = (node, owner, part) => {
    const field = document.createElement("input");
    const box = owner.getBoundingClientRect();
    const height = Math.max(28 / scale, box.height);
    const width = Math.max(160 / scale, box.width + 24 / scale);
    editing = { field, node, owner, part, old: node.data };
    field.value = flat(node.data);
    field.maxLength = 5000;
    field.addEventListener("blur", () => { if (editing?.field === field) stopEditing(true); });
    place();
    shadow.append(field);
    for (const [name, value] of Object.entries({ left: Math.max(0, Math.min(innerWidth - width, box.left + (box.width - width) / 2)), top: box.top + (box.height - height) / 2, width, height, fontSize: height * 0.6 })) field.style[name] = value + "px";
    field.focus();
    field.select();
  };
  const inField = (event) => Boolean(editing && (editing.field.contains(event.target) || (event.target === host && editing.field.value !== undefined)));
  const edit = (node) => {
    const owner = node?.parentElement;
    if (!owner || !idOf(owner) || (inSvg(owner) && !drawn(owner)) || owner.localName === "svg") return;
    const part = texts(owner).indexOf(node);
    // Sehr Langes käme nur gekürzt zurück
    if (part < 0 || node.data.length > 5000) return;
    if (owner !== chosen) choose(owner);
    if (drawn(owner)) { editDrawn(node, owner, part); return; }
    const field = document.createElement("canvas-text");
    field.contentEditable = "plaintext-only";
    editing = { field, node, owner, part, old: node.data };
    node.replaceWith(field);
    field.append(node.data);
    field.addEventListener("blur", () => { if (editing?.field === field) stopEditing(true); });
    place();
    field.focus();
    getSelection().selectAllChildren(field);
  };
  const firstText = (element) => element && (texts(element)[0] ?? [...element.querySelectorAll("[data-d]")].filter(visible).map((inner) => texts(inner)[0]).find(Boolean));

  // ---- Ziehen
  const area = () => document.querySelector("[data-flaeche]");
  // Ein Wort im Text lässt sich in SVG nicht allein verschieben
  const entire = (element) => (drawn(element) && element.closest("text")) || element;
  const subject = (target) => {
    let element = pick(target);
    if (element && inSvg(element) && !drawn(element)) element = element.closest("svg[data-d]") ?? element;
    // Wer in das Gewählte greift, zieht das Gewählte
    if (chosen && !fixed(chosen) && chosen.contains(target)) element = chosen;
    if (free) while (element && element.parentElement !== area()) element = element.parentElement?.closest("[data-d]") ?? null;
    element = entire(element);
    return element && !fixed(element) ? element : null;
  };
  const write = (element, value) => { if (value === null) element.removeAttribute("transform"); else element.setAttribute("transform", value); };
  const ctm = (element) => DOMMatrix.fromMatrix(element.getScreenCTM());
  // change gilt auf dem Schirm; gebraucht wird es im Maß des umgebenden Elements
  const shift = (element, before, parent, change) => {
    const m = parent.inverse().multiply(change).multiply(parent);
    const near = (value, digits) => Number(value.toFixed(digits)) + 0;
    const matrix = [near(m.a, 5), near(m.b, 5), near(m.c, 5), near(m.d, 5), near(m.e, 3), near(m.f, 3)];
    write(element, "matrix(" + matrix.join(" ") + ") " + (before ?? ""));
    place();
    return { op: "transform", id: idOf(element), matrix };
  };
  const endDrag = () => {
    if (drag?.style !== undefined && drag.moving) { if (drag.style === null) drag.element.removeAttribute("style"); else drag.element.setAttribute("style", drag.style); }
    if (drag?.parent && drag.moving) write(drag.element, drag.before);
    drag = null;
    for (const mark of [line, guideX, guideY]) draw(mark, null);
    place();
  };
  // Gleich umstellen: Der neue Stand braucht einen Moment, und der nächste Schritt zählt schon ab hier
  const send = (op) => {
    if (op.op === "move") { byId(op.next)[op.side](byId(op.id)); report(); place(); }
    post({ event: "op", op });
  };
  const overlap = (a, b, c, d) => Math.min(b, d) - Math.max(a, c);
  // Aus der Karte hinausgezogen ist die Karte gemeint, nicht ihre Überschrift
  const carried = (x, y) => {
    const holds = (box) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
    for (let element = drag.from; element && !fixed(element); element = element.parentElement?.closest("[data-d]")) if (siblings(element).length > 1 && element.parentElement && holds(element.parentElement.getBoundingClientRect())) return element;
    return drag.from;
  };
  const slot = (x, y) => {
    const element = carried(x, y);
    if (element !== drag.element) { drag.element = element; choose(element); }
    const all = siblings(drag.element);
    const boxes = all.map((element) => ({ element, box: element.getBoundingClientRect() }));
    const others = boxes.filter(({ element }) => element !== drag.element);
    if (others.length === 0) return null;
    const far = ({ box }) => Math.hypot(Math.max(box.left - x, 0, x - box.right), Math.max(box.top - y, 0, y - box.bottom));
    const next = others.reduce((best, one) => (far(one) < far(best) ? one : best));
    const { box } = next;
    // Steht ein Nachbar daneben, geht es um links und rechts, sonst um oben und unten
    const across = boxes.some((one) => one.element !== next.element && overlap(one.box.top, one.box.bottom, box.top, box.bottom) > Math.min(one.box.height, box.height) / 2 && overlap(one.box.left, one.box.right, box.left, box.right) < 1);
    const side = (across ? x < box.left + box.width / 2 : y < box.top + box.height / 2) ? "before" : "after";
    const wide = 3 / scale;
    draw(line, across
      ? { left: (side === "before" ? box.left : box.right) - wide / 2, top: box.top, width: wide, height: box.height }
      : { left: box.left, top: (side === "before" ? box.top : box.bottom) - wide / 2, width: box.width, height: wide });
    const [from, to] = [all.indexOf(drag.element), all.indexOf(next.element)];
    return (side === "before" ? to === from + 1 : to === from - 1) ? null : { next: idOf(next.element), side };
  };
  const snap = (dx, dy, off) => {
    const limit = 6 / scale;
    const base = (drag.parent ? board() : area()).getBoundingClientRect();
    const boxes = [base, ...[...(drag.parent ? drag.element.parentElement : area()).children].filter((one) => one !== drag.element && visible(one)).map((one) => one.getBoundingClientRect())];
    const settle = (delta, low, high) => {
      const own = [low, (low + high) / 2, high].map((value) => value + delta);
      let best = null;
      if (!off) for (const box of boxes) for (const line of low === drag.box.left && high === drag.box.right ? [box.left, box.left + box.width / 2, box.right] : [box.top, box.top + box.height / 2, box.bottom]) for (const value of own) {
        const gap = line - value;
        if (Math.abs(gap) <= limit && (!best || Math.abs(gap) < Math.abs(best.gap))) best = { gap, line };
      }
      return best;
    };
    const [x, y] = [settle(dx, drag.box.left, drag.box.right), settle(dy, drag.box.top, drag.box.bottom)];
    const thin = 1 / scale;
    draw(guideX, x && { left: x.line - thin / 2, top: base.top, width: thin, height: base.height });
    draw(guideY, y && { left: base.left, top: y.line - thin / 2, width: base.width, height: thin });
    return [dx + (x?.gap ?? 0), dy + (y?.gap ?? 0)];
  };
  const within = (value, low = -4000) => Math.max(low, Math.min(4000, Math.round(value)));
  const begin = (event, element, grip) => {
    if (drawn(element)) {
      drag = { element, from: element, grip, x: event.clientX, y: event.clientY, atX: event.clientX, atY: event.clientY, moving: false, result: null, box: element.getBoundingClientRect(), parent: ctm(element.parentElement), before: element.getAttribute("transform") };
      return;
    }
    const style = getComputedStyle(element);
    drag = {
      element, from: element, grip, x: event.clientX, y: event.clientY, atX: event.clientX, atY: event.clientY, moving: false, result: null, box: element.getBoundingClientRect(),
      ...(grip || free ? { style: element.getAttribute("style") } : {}),
      width: parseFloat(style.width) || element.getBoundingClientRect().width, height: parseFloat(style.height) || element.getBoundingClientRect().height, left: parseFloat(style.left) || 0, top: parseFloat(style.top) || 0
    };
  };
  const follow = (off) => {
    const [dx, dy] = [drag.atX - drag.x, drag.atY - drag.y];
    const { grip } = drag;
    let { element } = drag;
    if (drag.parent) {
      const { left, top, width, height } = drag.box;
      const change = new DOMMatrix();
      if (grip) {
        // Immer im Verhältnis: der Weg entlang der Diagonale, die Ecke gegenüber bleibt liegen
        const factor = Math.max(0.05, Math.min(20, ((width + dx) * width + (height + dy) * height) / (width * width + height * height || 1)));
        change.translateSelf(left, top).scaleSelf(factor).translateSelf(-left, -top);
      } else change.translateSelf(...snap(dx, dy, off));
      drag.result = shift(element, drag.before, drag.parent, change);
      return;
    }
    if (grip) {
      const set = {};
      if (grip.x) set.width = within(drag.width + dx, 1);
      if (grip.y) set.height = within(drag.height + dy, 1);
      // Bilder behalten an der Ecke ihr Verhältnis
      if (grip.x && grip.y && picture(element)) set.height = within(set.width * drag.height / drag.width, 1);
      drag.result = { op: "style", id: idOf(element), set };
    } else if (free) {
      const [x, y] = snap(dx, dy, off);
      drag.result = { op: "style", id: idOf(element), set: { left: within(drag.left + x), top: within(drag.top + y) } };
    } else {
      const found = slot(drag.atX, drag.atY);
      element = drag.element;
      drag.result = found && { op: "move", id: idOf(element), ...found };
    }
    if (drag.result?.set) { for (const [name, value] of Object.entries(drag.result.set)) element.style.setProperty(name, value + "px"); place(); }
  };
  const roll = () => {
    if (!drag?.moving || drag.grip || drag.parent || free) return;
    const edge = 40 / scale;
    const step = drag.atY < edge ? -12 : drag.atY > innerHeight - edge ? 12 : 0;
    if (step) { scrollBy({ top: step, behavior: "instant" }); follow(false); }
    requestAnimationFrame(roll);
  };
  addEventListener("pointerdown", (event) => {
    dragged = false;
    pressed = true;
    if (event.composedPath()[0] === host || event.target === host) return;
    if (editing) { if (editing.field.contains(event.target)) return; stopEditing(true); }
    endDrag();
    // Mit dem Finger rollt man; Verschieben geht dort über die Knöpfe
    if (event.button !== 0 || event.pointerType === "touch") return;
    const element = subject(event.target);
    if (element) begin(event, element, null);
  }, true);
  for (const grip of [gripX, gripY, gripXY]) grip.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !chosen) return;
    begin(event, entire(chosen), { x: Boolean(grip.dataset.x), y: Boolean(grip.dataset.y) });
  });
  addEventListener("pointermove", (event) => {
    if (event.buttons === 0) pressed = false;
    if (!drag) return;
    // Losgelassen wurde außerhalb des Rahmens, ohne dass es hier ankam
    if (event.buttons === 0) { endDrag(); return; }
    [drag.atX, drag.atY] = [event.clientX, event.clientY];
    if (!drag.moving) {
      if (Math.hypot(drag.atX - drag.x, drag.atY - drag.y) < 4 / scale) return;
      drag.moving = dragged = true;
      if (drag.element !== chosen) choose(drag.element);
      try { document.documentElement.setPointerCapture(event.pointerId); } catch { /* geht auch ohne */ }
      requestAnimationFrame(roll);
    }
    follow(event.altKey);
  }, true);
  addEventListener("pointerup", () => {
    pressed = false;
    // Zeit für den zweiten Klick eines Doppelklicks
    rest(300);
    const op = drag?.moving && drag.result;
    // Der neue Stand kommt gleich vom Programm; bis dahin bleibt es liegen, wo es losgelassen wurde
    if (op) drag.moving = false;
    if (drag) endDrag();
    if (op) send(op);
  }, true);
  addEventListener("blur", () => { pressed = false; });
  addEventListener("pointercancel", () => { pressed = false; endDrag(); }, true);

  // ---- Maus und Tasten
  // Eine fallen gelassene Datei öffnete der Browser sonst anstelle des Entwurfs
  for (const type of ["dragover", "drop"]) addEventListener(type, quiet, true);
  for (const type of ["mousedown", "mouseup", "dblclick", "submit", "dragstart", "auxclick", "contextmenu"]) addEventListener(type, (event) => {
    if (inField(event) && type !== "dragstart") return;
    quiet(event);
    if (type === "mousedown") focus();
    if (type !== "dblclick" || event.target === host) return;
    const spot = document.caretRangeFromPoint?.(event.clientX, event.clientY)?.startContainer;
    const under = event.target.closest?.("[data-d]");
    if (under === board() && under) return;
    if (drawn(under) && kind(under) !== "text") {
      // Eine Ebene tiefer
      const inner = chosen !== under && chosen?.contains(under) ? [...chosen.children].find((child) => child.contains(under)) : null;
      if (inner && idOf(inner)) choose(inner);
      return;
    }
    edit(spot?.nodeType === 3 && spot.data.trim() && under?.contains(spot) ? spot : firstText(under));
  }, true);
  addEventListener("click", (event) => {
    if (inField(event)) { event.preventDefault(); return; }
    quiet(event);
    // Die Leertaste auf einem Knopf ist kein Klick mit der Maus
    if (event.detail > 0 && !dragged && event.target !== host) choose(pick(event.target));
  }, true);
  const nudge = (event) => {
    rest(250);
    const back = event.key === "ArrowUp" || event.key === "ArrowLeft";
    if (drawn(chosen)) {
      const step = (back ? -1 : 1) * (event.shiftKey ? 10 : 1);
      const upright = event.key === "ArrowUp" || event.key === "ArrowDown";
      const sheet = ctm(board());
      const element = entire(chosen);
      post({ event: "op", op: shift(element, element.getAttribute("transform"), ctm(element.parentElement), sheet.multiply(new DOMMatrix().translateSelf(upright ? 0 : step, upright ? step : 0)).multiply(sheet.inverse())) });
      return;
    }
    if (!chosen || fixed(chosen) || inSvg(chosen)) return;
    if (free) {
      if (chosen.parentElement !== area()) return;
      const style = getComputedStyle(chosen);
      const step = (back ? -1 : 1) * (event.shiftKey ? 10 : 1);
      const upright = event.key === "ArrowUp" || event.key === "ArrowDown";
      const set = { left: within((parseFloat(style.left) || 0) + (upright ? 0 : step)), top: within((parseFloat(style.top) || 0) + (upright ? step : 0)) };
      for (const [name, value] of Object.entries(set)) chosen.style.setProperty(name, value + "px");
      place();
      post({ event: "op", op: { op: "style", id: idOf(chosen), set } });
      return;
    }
    const near = siblings(chosen);
    const next = near[near.indexOf(chosen) + (back ? -1 : 1)];
    if (next) send({ op: "move", id: idOf(chosen), next: idOf(next), side: back ? "before" : "after" });
  };
  // Um die Mitte, damit es an seinem Platz bleibt
  const resize = (factor) => {
    rest(250);
    const element = entire(chosen);
    const box = element.getBoundingClientRect();
    const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
    post({ event: "op", op: shift(element, element.getAttribute("transform"), ctm(element.parentElement), new DOMMatrix().translateSelf(x, y).scaleSelf(factor).translateSelf(-x, -y)) });
  };
  addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    if (editing) {
      if (event.key === "Enter" || event.key === "Escape") { quiet(event); stopEditing(event.key === "Enter"); focus(); }
      return;
    }
    if (drag?.moving && event.key === "Escape") { quiet(event); endDrag(); return; }
    const arrow = event.key.startsWith("Arrow");
    if (event.ctrlKey || event.metaKey) {
      const key = event.key.toLowerCase();
      if (event.altKey) return;
      if (key === "z" || key === "y") { quiet(event); post({ event: "step", direction: key === "y" || event.shiftKey ? "redo" : "undo" }); }
      else if (key === "d") { quiet(event); if (chosen && !fixed(chosen)) post({ event: "op", op: { op: "duplicate", id: idOf(chosen) } }); }
      return;
    }
    if (event.altKey) {
      if (arrow) { quiet(event); nudge(event); }
      else if (/^[+-]$/.test(event.key) && drawn(chosen)) { quiet(event); resize(event.key === "+" ? 1.1 : 1 / 1.1); }
      return;
    }
    if (event.key === "Tab") return;
    if (event.key === "Delete" || event.key === "Backspace") { quiet(event); if (chosen && !fixed(chosen)) post({ event: "op", op: { op: "delete", id: idOf(chosen) } }); return; }
    if (event.key === "Enter" || event.key === "F2") { quiet(event); edit(firstText(chosen)); return; }
    const all = [...document.querySelectorAll("[data-d]")].filter(visible);
    const at = all.indexOf(chosen);
    let next;
    if (event.key === "Escape") next = chosen?.parentElement?.closest("[data-d]") ?? null;
    else if (event.key === "ArrowDown" || event.key === "ArrowRight") next = all[Math.min(at + 1, all.length - 1)];
    else if (event.key === "ArrowUp" || event.key === "ArrowLeft") next = all[Math.max(at - 1, 0)];
    else if (event.key.length === 1) { quiet(event); return; }
    else return;
    quiet(event);
    if (next === undefined || next === chosen) return;
    choose(next);
    next?.scrollIntoView({ block: "nearest", behavior: "instant" });
  }, true);

  // ---- Verbindung zur Oberfläche
  const views = () => [...document.querySelectorAll("[data-ansicht]")];
  // Die Skripte des Entwurfs ruhen; ohne das bliebe jede App auf ihrer ersten Ansicht stehen
  const show = (name) => { if (views().some((view) => view.dataset.ansicht === name)) for (const view of views()) view.hidden = view.dataset.ansicht !== name; };
  let waiting = false;
  addEventListener("scroll", () => {
    place();
    if (waiting) return;
    waiting = true;
    requestAnimationFrame(() => { waiting = false; post({ event: "scroll", top: Math.round(scrollY) }); });
  }, { passive: true, capture: true });
  addEventListener("resize", () => { place(); if (chosen && !editing && !drag) report(); });
  addEventListener("message", (event) => {
    if (event.source !== parent || !event.data) return;
    const { type, id, top, view, set } = event.data;
    if (event.data.scale > 0) { scale = event.data.scale; place(); }
    if (type === "view") { show(view); choose(null); scrollTo({ top: 0, behavior: "instant" }); }
    else if (type === "select") { const found = byId(id); if (found !== chosen) choose(found, false); }
    else if (type === "try") {
      const element = byId(id);
      if (element && tried?.element !== element) tried = { element, style: element.getAttribute("style") };
      if (element && Object.keys(set ?? {}).length === 0) { if (tried.style === null) element.removeAttribute("style"); else element.setAttribute("style", tried.style); }
      for (const [name, value] of Object.entries(element ? set ?? {} : {})) if (tryable.has(name)) element.style.setProperty(name, value);
      place();
    } else if (type === "release") {
      clearTimeout(leaving);
      const check = () => {
        if (editing || drag?.moving || pressed || performance.now() < restUntil) leaving = setTimeout(check, 30);
        else post({ event: "released" });
      };
      check();
    } else if (type === "restore") {
      free = event.data.free === true && Boolean(area());
      if (view) show(view);
      scrollTo({ top: Number(top) || 0, behavior: "instant" });
      // Nach einer Änderung heißt das Element vielleicht anders oder ist weg: Die Oberfläche zeigt, was wirklich gewählt ist
      if (id !== null) choose(byId(id));
      post({ event: "settled" });
    }
  });
  addEventListener("DOMContentLoaded", () => {
    // Gesperrte Felder melden keinen Klick und wären sonst nicht wählbar
    for (const element of document.querySelectorAll(":disabled")) element.disabled = false;
    document.documentElement.append(host);
    // Ein frisch angelegter Rahmen hat anfangs keine Größe: Maße und Rollstelle wären falsch. Auf resize ist dabei kein Verlass
    const ready = () => { if (innerWidth > 0) post({ event: "ready", views: [...new Set(views().map((view) => view.dataset.ansicht.slice(0, 60)).filter(Boolean))].slice(0, 30) }); else setTimeout(ready, 20); };
    ready();
  });
})();`;
