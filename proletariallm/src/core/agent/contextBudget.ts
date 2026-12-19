import type { ProviderRequest } from "@/provider/core/contracts";

/**
 * Kontextbudget für den Gesprächsverlauf.
 *
 * Ollama schneidet einen Prompt, der größer als sein Kontextfenster (num_ctx) ist, ohne Fehler
 * ab. Das Budget wird deshalb aus dem echten Fenster gerechnet: Fenster minus fester Anteil
 * (System-Prompt + Tool-Schemas) minus Reserve für die Antwort. num_ctx selbst steht in der
 * Modelfile (PARAMETER num_ctx), weil die OpenAI-kompatible Schnittstelle es nicht pro Anfrage annimmt.
 */

/** Vorsichtig geschätzt: deutscher Text, Code und JSON liegen eher bei 3 als bei 4 Zeichen je Token. */
export const CHARS_PER_TOKEN = 3;
/** Passt zu PARAMETER num_ctx in der Modelfile. Vorsichtig, weil 27B in Q3 schon 14 GB von 16 GB VRAM belegt. */
export const DEFAULT_CONTEXT_TOKENS = 8192;
export const DEFAULT_OUTPUT_RESERVE_TOKENS = 1536;
/** Untergrenze, damit wenigstens die aktuelle Frage samt letztem Tool-Ergebnis Platz hat. */
export const MIN_HISTORY_CHARS = 2000;

function numberFromEnv(name: string): number | undefined {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return undefined;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

export function contextTokens(override?: number): number {
  return override ?? numberFromEnv("PROLETARIA_CONTEXT_TOKENS") ?? DEFAULT_CONTEXT_TOKENS;
}

/** Platz für Denken + Antwort: ein Viertel des Fensters, damit auch ganze Dateien in einen write-Aufruf passen. */
export function outputReserveTokens(contextOverride?: number): number {
  return numberFromEnv("PROLETARIA_OUTPUT_RESERVE_TOKENS") ??
    Math.max(DEFAULT_OUTPUT_RESERVE_TOKENS, contextTokens(contextOverride) > DEFAULT_CONTEXT_TOKENS ? Math.floor(contextTokens(contextOverride) / 4) : 0);
}

/** Zeichen, die jede Anfrage unabhängig vom Verlauf mitschickt. */
export function fixedRequestChars(request: Pick<ProviderRequest, "systemPrompt" | "tools">): number {
  return (request.systemPrompt?.length ?? 0) + (request.tools ? JSON.stringify(request.tools).length : 0);
}

/**
 * Zeichenbudget für den Verlauf. PROLETARIA_CONTEXT_CHARS setzt es hart (alter Schalter);
 * sonst: (Fenster − fester Anteil − Antwortreserve) × CHARS_PER_TOKEN.
 */
export function historyBudgetChars(fixedChars: number, options: { contextTokens?: number; outputReserveTokens?: number } = {}): number {
  const hard = numberFromEnv("PROLETARIA_CONTEXT_CHARS");
  if (hard !== undefined) return hard;
  const reserve = options.outputReserveTokens ?? outputReserveTokens(options.contextTokens);
  const available = contextTokens(options.contextTokens) - Math.ceil(fixedChars / CHARS_PER_TOKEN) - reserve;
  return Math.max(MIN_HISTORY_CHARS, available * CHARS_PER_TOKEN);
}
