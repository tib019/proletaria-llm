import { recommendSlots, throughput, type Run } from "../src/core/firma/measure";

const [base = "http://localhost:8080/v1", model = "local", most = "2"] = process.argv.slice(2);

async function ask(n: number): Promise<Run> {
  const started = Date.now();
  const response = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    // Verschiedene Texte, sonst hilft der Prompt-Cache mit
    body: JSON.stringify({ model, max_tokens: 400, messages: [{ role: "user", content: `Aufgabe ${n}-${started}: Schreibe eine TypeScript-Klasse für einen LRU-Cache und erkläre sie.` }] })
  });
  if (!response.ok) throw new Error(`Server antwortet mit ${response.status}: ${(await response.text()).slice(0, 300)}`);
  const body = (await response.json()) as { usage?: { completion_tokens?: number } };
  const tokens = body.usage?.completion_tokens;
  if (!tokens) throw new Error("Der Server meldet keine Token-Zahl (usage.completion_tokens), so lässt sich nichts messen.");
  return { tokens, ms: Date.now() - started };
}

await ask(0);
const results: Array<{ slots: number; tps: number }> = [];
for (let slots = 1; slots <= Number(most); slots += 1) {
  const started = Date.now();
  const runs = await Promise.all(Array.from({ length: slots }, (_, i) => ask(i + 1)));
  const tps = throughput(runs, Date.now() - started);
  results.push({ slots, tps });
  console.log(`${slots} gleichzeitig: ${tps.toFixed(1)} Tokens/s zusammen, ${(tps / slots).toFixed(1)} je Agent`);
}
console.log(`Empfehlung: ${recommendSlots(results)} Platz/Plätze`);
