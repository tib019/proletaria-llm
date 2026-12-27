import type { UiDesignKind, UiUpload } from "../state";
import { designRequest, MAX_PURPOSE } from "./DesignForm";

export { MAX_PURPOSE };
const MAX_TITLE = 60;

// \b kennt keine Umlaute, deshalb erst in Wörter zerlegen. Deutsch hängt das Hauptwort hinten an
// („Tattooseite“), davor zählt es nur mit „-entwurf“ oder „-design“ („Logoentwurf“).
const named = (heads: string, ending = "(?:n|e|s|en)?") => new RegExp(`(?:${heads})${ending}(?:s?(?:entwurf|design))?$`);
const KINDS: [UiDesignKind, RegExp][] = [
  ["logo", named("logo|signet|wortmarke")],
  // nicht „Kompost“
  ["canvas", named("flyer|plakat|poster|banner|folie|visitenkarte|einladung(?:skarte)?|canvas|(?<!kom)post")],
  // nicht „knapp“ oder „schnapp“
  ["app", named("(?<!kn|schn|kl|p|schl|h|kr|t)app|dashboard|oberfläche")],
  // nicht „Rückseite“
  ["webseite", named("website|(?<!bei|rück|vorder)seite|(?:home|landing)page")]
];

/** Die Wörter des Textes in ihrer Reihenfolge, klein geschrieben */
const words = (text: string) => text.normalize("NFC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

export function kindFrom(text: string): UiDesignKind {
  for (const word of words(text)) {
    const found = KINDS.find(([, pattern]) => pattern.test(word));
    if (found) return found[0];
  }
  return "webseite";
}

const SIZES: [RegExp, number, number][] = [[named("flyer|plakat|poster|einladung(?:skarte)?"), 794, 1123], [named("folie|banner"), 1920, 1080]];

export function sizeFrom(text: string): { width: number; height: number } {
  for (const word of words(text)) {
    const found = SIZES.find(([pattern]) => pattern.test(word));
    if (found) return { width: found[1], height: found[2] };
  }
  return { width: 1080, height: 1080 };
}

const OPENING = /^(?:bitte\s+)?(?:entwirf|entwerfe|erstelle|erstell|mache|mach|baue|bau)(?!\p{L})(?:\s+mir(?!\p{L}))?(?:\s+bitte(?!\p{L}))?(?:\s+(?:einen|eine|ein)(?!\p{L}))?/iu;

export function titleFrom(text: string): string {
  const [sentence] = text.trim().split(/[.!?](?=\s|$)|\n/);
  const rest = sentence.replace(OPENING, "").replace(/^[\s,:;–-]+|[\s.!?,:;–-]+$/g, "");
  if (!rest) return "Entwurf";
  let title = rest[0].toUpperCase() + rest.slice(1);
  if (title.length > MAX_TITLE) {
    const space = title.lastIndexOf(" ", MAX_TITLE);
    title = title.slice(0, space > 0 ? space : MAX_TITLE).replace(/[\s,:;–-]+$/, "");
  }
  return title;
}

/** Der Auftrag aus dem großen Feld; ohne Text gibt es keinen */
export function promptRequest(text: string, images: UiUpload[], kind = kindFrom(text)) {
  return designRequest({ kind, title: titleFrom(text), purpose: text, audience: "", tone: "", size: sizeFrom(text), variants: kind === "logo" ? 3 : 1 }, images);
}

/** Vor dem Senden: entweder der Auftrag oder der Grund, warum er noch nicht losgeht */
export function checkPrompt(text: string, images: UiUpload[], kind?: UiDesignKind): { request: NonNullable<ReturnType<typeof promptRequest>> } | { hint: string } {
  const length = text.trim().length;
  if (length > MAX_PURPOSE) return { hint: `Höchstens ${MAX_PURPOSE} Zeichen, dein Text hat ${length}. Kürze ihn, dann geht er los.` };
  const request = promptRequest(text, images, kind);
  return request ? { request } : { hint: "Beschreibe auch in Worten, was du willst." };
}
