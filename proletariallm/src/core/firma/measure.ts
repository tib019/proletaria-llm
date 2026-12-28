export interface Run { tokens: number; ms: number }

/** Durchsatz aller gleichzeitigen Anfragen zusammen, in Tokens pro Sekunde. */
export function throughput(runs: Run[], wallMs: number): number {
  return wallMs > 0 ? runs.reduce((sum, r) => sum + r.tokens, 0) / (wallMs / 1000) : 0;
}

/** Lohnt sich ein zweiter Platz? Erst ab 20 % mehr Durchsatz, sonst werden nur beide langsamer. */
export function recommendSlots(results: Array<{ slots: number; tps: number }>): number {
  const sorted = [...results].sort((a, b) => a.slots - b.slots);
  let best = sorted[0];
  for (const r of sorted.slice(1)) if (r.tps > best.tps && r.tps >= best.tps * 1.2) best = r;
  return best?.slots ?? 1;
}
