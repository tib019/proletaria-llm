/** Nachrichten aus der Vorschau. Sie gelten als nicht vertrauenswürdig und werden beim Empfänger geprüft. */
export type CanvasMessage =
  /** views: Namen der Ansichten einer App */
  | { type: "canvas"; event: "ready"; views: string[] }
  | { type: "canvas"; event: "select"; id: string | null; label: string }
  | { type: "canvas"; event: "scroll"; top: number };
export type CanvasCommand =
  /** nach dem Neuladen: Ansicht, Stelle und Auswahl wiederherstellen */
  | { type: "restore"; id: string | null; top: number; view: string | null }
  | { type: "select"; id: string | null }
  | { type: "view"; view: string };

export const CANVAS_STYLE = "[data-canvas-wahl]{outline:2px solid #b3261e!important;outline-offset:2px!important}[data-d]:hover{outline:1px dashed #b3261e;outline-offset:2px}*{cursor:default!important}";

/** Läuft als einziges Skript im Rahmen, solange bearbeitet wird. Der Entwurf selbst ruht. */
export const CANVAS_SCRIPT = `(() => {
  const names = { a: "Link", button: "Knopf", h1: "Überschrift", h2: "Überschrift", h3: "Überschrift", h4: "Überschrift", p: "Absatz", img: "Bild", svg: "Grafik", input: "Eingabefeld", textarea: "Eingabefeld", select: "Auswahlfeld", label: "Beschriftung", ul: "Liste", ol: "Liste", li: "Listenpunkt", nav: "Navigation", header: "Kopfbereich", footer: "Fußbereich", main: "Hauptbereich", section: "Abschnitt", article: "Beitrag", form: "Formular", table: "Tabelle" };
  const groups = new Set(["ul", "ol", "nav", "header", "footer", "main", "section", "article", "form", "table", "div", "svg"]);
  const post = (message) => parent.postMessage({ type: "canvas", ...message }, "*");
  let chosen = null;
  const label = (element) => {
    const tag = element.localName;
    const text = groups.has(tag) ? "" : (element.textContent || element.getAttribute("placeholder") || element.getAttribute("alt") || "").replace(/\\s+/g, " ").trim();
    return ((names[tag] || "Element") + " " + text).trim().slice(0, 60);
  };
  const choose = (element, tell = true) => {
    chosen?.removeAttribute("data-canvas-wahl");
    chosen = element;
    chosen?.setAttribute("data-canvas-wahl", "");
    if (tell) post({ event: "select", id: element ? element.getAttribute("data-d") : null, label: element ? label(element) : "" });
  };
  const quiet = (event) => { event.preventDefault(); event.stopImmediatePropagation(); };
  for (const type of ["mousedown", "mouseup", "dblclick", "submit", "dragstart", "auxclick", "contextmenu"]) addEventListener(type, (event) => { quiet(event); if (type === "mousedown") focus(); }, true);
  addEventListener("click", (event) => {
    quiet(event);
    // Die Leertaste auf einem Knopf ist kein Klick mit der Maus
    if (event.detail > 0) choose(event.target.closest?.("[data-d]") ?? null);
  }, true);
  addEventListener("keydown", (event) => {
    if (event.key === "Tab" || event.ctrlKey || event.metaKey || event.altKey) return;
    const all = [...document.querySelectorAll("[data-d]")].filter((element) => element.getClientRects().length > 0);
    const at = all.indexOf(chosen);
    let next;
    if (event.key === "Escape") next = chosen?.parentElement?.closest("[data-d]") ?? null;
    else if (event.key === "ArrowDown" || event.key === "ArrowRight") next = all[Math.min(at + 1, all.length - 1)];
    else if (event.key === "ArrowUp" || event.key === "ArrowLeft") next = all[Math.max(at - 1, 0)];
    else if (event.key.length === 1 || event.key === "Enter") { quiet(event); return; }
    else return;
    quiet(event);
    if (next === undefined || next === chosen) return;
    choose(next);
    next?.scrollIntoView({ block: "nearest", behavior: "instant" });
  }, true);
  const views = () => [...document.querySelectorAll("[data-ansicht]")];
  // Die Skripte des Entwurfs ruhen; ohne das bliebe jede App auf ihrer ersten Ansicht stehen
  const show = (name) => { if (views().some((view) => view.dataset.ansicht === name)) for (const view of views()) view.hidden = view.dataset.ansicht !== name; };
  let waiting = false;
  addEventListener("scroll", () => {
    if (waiting) return;
    waiting = true;
    requestAnimationFrame(() => { waiting = false; post({ event: "scroll", top: Math.round(scrollY) }); });
  }, { passive: true });
  addEventListener("message", (event) => {
    if (event.source !== parent || !event.data) return;
    const { type, id, top, view } = event.data;
    const find = () => [...document.querySelectorAll("[data-d]")].find((element) => element.getAttribute("data-d") === id) ?? null;
    if (type === "view") { show(view); choose(null); scrollTo({ top: 0, behavior: "instant" }); }
    else if (type === "select") choose(find(), false);
    else if (type === "restore") {
      if (view) show(view);
      scrollTo({ top: Number(top) || 0, behavior: "instant" });
      // Nach einer Änderung heißt das Element vielleicht anders oder ist weg: Die Oberfläche zeigt, was wirklich gewählt ist
      if (id !== null) choose(find());
    }
  });
  addEventListener("DOMContentLoaded", () => {
    // Gesperrte Felder melden keinen Klick und wären sonst nicht wählbar
    for (const element of document.querySelectorAll(":disabled")) element.disabled = false;
    post({ event: "ready", views: [...new Set(views().map((view) => view.dataset.ansicht.slice(0, 60)).filter(Boolean))].slice(0, 30) });
  });
})();`;
