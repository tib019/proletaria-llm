/** Gehört nicht zum Sichtbaren und ist auf der Canvas nicht wählbar */
const SKIP = new Set(["html", "head", "body", "title", "meta", "link", "base", "style", "script", "noscript", "template"]);
const VALID = /^[1-9]\d{0,8}$/;

function eachElement(html: string, visit: (element: HTMLRewriterTypes.Element) => void): string {
  return new HTMLRewriter().on("*", { element: visit }).transform(html);
}

/** Größte vergebene Kennung */
export function lastId(html: string): number {
  let max = 0;
  eachElement(html, (element) => {
    const id = element.getAttribute("data-d");
    if (id && VALID.test(id)) max = Math.max(max, Number(id));
  });
  return max;
}

/**
 * Jedes sichtbare Element bekommt eine Kennung data-d. Vorhandene eindeutige bleiben, damit eine Auswahl gültig bleibt.
 * after: Bis hier waren Kennungen schon einmal vergeben und kommen nicht wieder.
 */
export function assignIds(html: string, after = 0): string {
  let max = Math.max(after, lastId(html));
  const seen = new Set<string>();
  return eachElement(html, (element) => {
    if (SKIP.has(element.tagName.toLowerCase())) return;
    const id = element.getAttribute("data-d");
    if (id && VALID.test(id) && !seen.has(id)) { seen.add(id); return; }
    element.setAttribute("data-d", String(max += 1));
  });
}

export function stripIds(html: string): string {
  return eachElement(html, (element) => { if (element.hasAttribute("data-d")) element.removeAttribute("data-d"); });
}

/** Quelltext eines Elements samt Inhalt. Ohne schließendes Tag reicht er bis zum Ende des Elternteils. */
export function elementSource(html: string, id: string): string | undefined {
  if (!VALID.test(id)) return undefined;
  const mark = crypto.randomUUID();
  const [start, end] = [`<!--a${mark}-->`, `<!--z${mark}-->`];
  let found = false;
  const marked = eachElement(html, (element) => {
    if (found || element.getAttribute("data-d") !== id) return;
    found = true;
    element.before(start, { html: true });
    element.after(end, { html: true });
  });
  if (!found) return undefined;
  const from = marked.indexOf(start) + start.length;
  const to = marked.indexOf(end);
  return marked.slice(from, to < 0 ? undefined : to);
}

/** Namen in id, die mehrmals vorkommen; Sprungmarken und Beschriftungen träfen sonst das falsche Element */
export function duplicateIds(html: string): string[] {
  const seen = new Map<string, number>();
  new HTMLRewriter().on("[id]", { element(element) { const id = element.getAttribute("id")!; seen.set(id, (seen.get(id) ?? 0) + 1); } }).transform(html);
  return [...seen].flatMap(([id, count]) => (count > 1 ? [id.slice(0, 60)] : []));
}
