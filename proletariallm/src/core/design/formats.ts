import type { DesignKind } from "./store";

export type ExportFormat = "html" | "png" | "pdf" | "svg" | "ico";
/** Ohne weitere Importe, damit auch die Oberfläche es benutzen kann */
export const exportFormats = (kind: DesignKind): ExportFormat[] => (kind === "logo" ? ["svg", "png", "ico"] : ["html", "png", "pdf"]);
