import type { ToolDefinition } from "@/runtime/tools";
import { fail, ok } from "@/runtime/tools/core/util";
import { checkDesign } from "./check";
import { logoBox } from "./logo";
import { withStyle } from "./style";
import type { DesignMeta, DesignStore } from "./store";

const MAX_EDITS = 12;
const MAX_HTML = 1_000_000;

type Frame = Partial<Pick<DesignMeta, "kind" | "size" | "style">> & { /** Name, der im Logo als Schrift stehen muss */ words?: string };

const letters = (text: string) => text.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
/** Wörter, die im Logo nicht ganz als Schrift stehen: Gern ersetzt das Modell einen Buchstaben durch eine Form, und dann fehlt er */
function missingWords(html: string, words: string): string[] {
  let text = "";
  new HTMLRewriter().on("svg[data-logo] text", { text(chunk) { text += chunk.text; } }).transform(html);
  const written = letters(text.replace(/&amp;/g, "&"));
  return words.split(/\s+/).filter((word) => !written.includes(letters(word)));
}

function incomplete(html: string, { kind, size }: Frame): string | undefined {
  if (html.length > MAX_HTML) return "Der Entwurf ist größer als 1 MB.";
  if (!/<html[\s>]/i.test(html)) return "Es fehlt <html>. Gebraucht wird die vollständige Datei.";
  // Fehlt das Ende, wurde die Antwort meist am Token-Limit abgeschnitten
  if (!/<\/html\s*>/i.test(html)) return "Es fehlt </html>, die Datei ist unvollständig. Kürzer fassen und noch einmal ganz schreiben.";
  if (kind === "logo" && !logoBox(html)) return "Gebraucht wird genau ein <svg data-logo viewBox=\"0 0 Breite Höhe\"> mit 64 bis 2000 je Seite.";
  // Als Datei stünde das Logo sonst ohne seine Farben da
  if (kind === "logo" && /<style[\s>]/i.test(html)) return "Ein Logo hat kein <style>. Farben und Schrift als Attribute an die Teile schreiben.";
  if (size) {
    let style: string | undefined;
    new HTMLRewriter().on("[data-flaeche]", { element(element) { style ??= (element.getAttribute("style") ?? "").replace(/\s/g, ""); } }).transform(html);
    const has = (name: string, value: number) => new RegExp(`(^|;)${name}:${value}px(;|$)`).test(style ?? "");
    if (!has("width", size.width) || !has("height", size.height)) return `Gebraucht wird genau eine Fläche: <main data-flaeche style="position:relative;width:${size.width}px;height:${size.height}px;overflow:hidden">.`;
  }
  return undefined;
}

/** Werkzeuge für genau einen Entwurf. Der Name steht fest, das Modell kann keine andere Datei nennen. */
export function designTools(store: DesignStore, name: string, frame: Frame = {}): ToolDefinition[] {
  const { kind, size, style, words } = frame;
  let last = "";
  let stuck = false;
  /** Das Modell sieht sein Ergebnis nicht; ohne Browser entfällt nur der Hinweis */
  const measured = async (done: string, signal?: AbortSignal) => {
    // Hat der Browser einmal nicht geantwortet, kostete jeder weitere Versuch wieder die ganze Wartezeit
    const html = await store.read(name);
    const found = kind && !stuck && !signal?.aborted ? await checkDesign(await store.inline(name, html), kind, size, signal).catch(() => { stuck = true; return []; }) : [];
    const list = [...(words ? missingWords(html, words).map((word) => `„${word}“ steht nicht vollständig als <text> im Logo. Jeden Buchstaben als Schrift schreiben, keinen durch eine Form ersetzen.`) : []), ...found.map(({ text }) => text)].map((text) => `- ${text}`).join("\n");
    // Zweimal dasselbe: Es ist Absicht oder das Modell kommt nicht weiter
    const again = list === last;
    last = list;
    return ok(!list || again ? done : `${done}\nNachgemessen:\n${list}\nMit design_edit beheben${size ? ": Texte breiter machen, verschieben oder Platz schaffen" : ""}.`);
  };
  return [
    {
      name: "design_read",
      description: "Zeigt den aktuellen Quelltext des Entwurfs. data-d sind Kennungen des Programms.",
      dangerLevel: "low",
      readOnly: true,
      inputSchema: { type: "object", properties: {} },
      async execute() {
        return ok((await store.read(name)) || "(Der Entwurf ist noch leer. Mit design_write anlegen.)");
      }
    },
    {
      name: "design_write",
      description: "Schreibt den Entwurf komplett als eine HTML-Datei. Nur für den ersten Entwurf oder wenn der Nutzer einen ganz neuen will; sonst design_edit.",
      dangerLevel: "low",
      inputSchema: {
        type: "object",
        properties: { html: { type: "string" }, replace_all_content: { type: "boolean", description: "true, wenn der bestehende Entwurf ganz ersetzt werden soll" } },
        required: ["html"]
      },
      async execute(input, context) {
        if (typeof input.html !== "string") return fail("Parameter html fehlt.");
        const problem = incomplete(input.html, frame);
        if (problem) return fail(`${problem} Nichts geschrieben.`);
        if (input.replace_all_content !== true && (await store.read(name))) return fail("Es gibt schon einen Entwurf. Für Änderungen design_edit verwenden; nur für einen ganz neuen replace_all_content=true.");
        await store.write(name, style && kind !== "logo" ? withStyle(input.html, style) : input.html);
        return measured("Entwurf geschrieben.", context.services.signal);
      }
    },
    {
      name: "design_edit",
      description: `Ändert den Entwurf gezielt: 1 bis ${MAX_EDITS} Ersetzungen nacheinander. Jeder old_string muss genau einmal vorkommen. Passt eine nicht, wird nichts geändert.`,
      dangerLevel: "low",
      inputSchema: {
        type: "object",
        properties: {
          edits: {
            type: "array",
            items: { type: "object", properties: { old_string: { type: "string" }, new_string: { type: "string" } }, required: ["old_string", "new_string"] }
          }
        },
        required: ["edits"]
      },
      async execute(input, context) {
        const edits = input.edits;
        if (!Array.isArray(edits) || edits.length < 1 || edits.length > MAX_EDITS) return fail(`edits braucht 1 bis ${MAX_EDITS} Ersetzungen.`);
        // Immer frisch von der Platte: Der Nutzer darf die Datei zwischendurch selbst ändern
        let html = await store.read(name);
        for (const [i, edit] of (edits as Array<Record<string, unknown> | null>).entries()) {
          const refuse = (reason: string) => fail(`Änderung ${i + 1} ${reason} Nichts geändert.`);
          const [from, to] = [edit?.old_string, edit?.new_string];
          if (typeof from !== "string" || typeof to !== "string" || from === "") return refuse("ist unvollständig.");
          const [search, replacement] = [from.replace(/\r\n/g, "\n"), to.replace(/\r\n/g, "\n")];
          if (search === replacement) return refuse("ändert nichts.");
          const count = html.split(search).length - 1;
          if (count === 0) return refuse("nicht gefunden. Mit design_read nachsehen.");
          if (count > 1) return refuse(`passt ${count}-mal. Mehr Umgebung angeben.`);
          html = html.replace(search, () => replacement);
        }
        const problem = incomplete(html, frame);
        if (problem) return fail(`${problem} Nichts geändert.`);
        await store.write(name, html);
        return measured(`${edits.length} ${edits.length === 1 ? "Änderung" : "Änderungen"} geschrieben.`, context.services.signal);
      }
    }
  ];
}
