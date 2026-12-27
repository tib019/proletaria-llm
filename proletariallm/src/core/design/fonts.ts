export type FontName = "system" | "serif" | "schmal" | "schreibmaschine";
/** Nur Schriften, die der Rechner schon hat. Ohne Importe, damit auch die Oberfläche es benutzen kann */
export const FONTS: Record<FontName, { label: string; stack: string }> = {
  system: { label: "Serifenlos", stack: "system-ui,'Segoe UI',Helvetica,Arial,sans-serif" },
  serif: { label: "Serifen", stack: "Georgia,Cambria,'Times New Roman',serif" },
  schmal: { label: "Schmal", stack: "'Arial Narrow','Roboto Condensed','Helvetica Neue Condensed',Arial,sans-serif" },
  schreibmaschine: { label: "Schreibmaschine", stack: "Consolas,'Cascadia Mono',Menlo,monospace" }
};
