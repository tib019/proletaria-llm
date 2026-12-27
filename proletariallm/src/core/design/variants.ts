import type { DesignKind } from "./store";

export interface VariantBrief { title: string; text: string }

const LOGO: VariantBrief[] = [
  { title: "Bildzeichen mit Namen", text: "Ein eigenständiges, einfaches Zeichen, daneben der Name. Das Zeichen muss auch allein funktionieren." },
  { title: "Wortmarke", text: "Nur der Name als Schrift, kein Bildzeichen. Eine einzige Besonderheit an einem Buchstaben macht ihn unverwechselbar." },
  { title: "Monogramm", text: "Nur ein oder zwei Anfangsbuchstaben, zu einer geschlossenen Form gebaut, quadratisch. Der volle Name kommt nicht vor." }
];
const OTHER: VariantBrief[] = [
  { title: "Ruhig und sachlich", text: "Viel Weißraum, klare Linien, eine zurückhaltende Farbe, kleine Kontraste in der Größe." },
  { title: "Kräftig und plakativ", text: "Große Schrift, starke Farbflächen, harte Kontraste, ein deutlicher Blickfang." },
  { title: "Warm und erzählend", text: "Warme Farben, eine Serifenschrift für Überschriften, weiche Ecken, Text und Abschnitte im Wechsel." }
];

/** Feste Richtungen: Ohne sie entwirft das Modell mehrmals fast dasselbe */
export const variantBriefs = (kind: DesignKind): VariantBrief[] => (kind === "logo" ? LOGO : OTHER);
