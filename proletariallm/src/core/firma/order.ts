import { clip } from "@/runtime/skills";
import { parsePlan } from "@/core/plan/parse";

export interface OrderText { id: string; runde: number; auftrag: string; hinweis?: string; pruefen: string[] }

const LEITSATZ = "Der Auftrag ist frei formuliert. Sieh dir zuerst an, wie das Projekt aufgebaut ist, und halte dich an seinen Stil. Ergänze Tests, wo das Projekt welche hat.";
const RÜCKMELDUNG = "Eine frühere Runde liegt hinter dir. Was davon übernommen wurde, steht schon in den Dateien. Dazu kam zurück:";

/** Titel: erste Zeile, ohne Zeichen, die die Commit-Nachricht zerlegen könnten. */
function titel(auftrag: string): string {
  const zeile = auftrag.trim().split(/\r?\n/)[0].replace(/["'`\\$]/g, "");
  // „Tests 5 passed“ würde als erwartete Testzahl gelten
  return clip(zeile.replace(/Tests(?=\s+\d+\s+passed)/g, "Test"), 70);
}

/** Zitat: vor jeder Zeile „> “, damit Text im Auftrag weder Überschrift noch Codeblock bleibt. */
function zitat(text: string): string {
  return text.split("\n").map((l) => `> ${l.replace(/\s+$/, "")}`).join("\n");
}

/** Ein freier Auftrag als Plan mit genau einer Aufgabe. */
export function orderPlan(order: OrderText): string {
  const title = titel(order.auftrag);
  const teile: string[] = [];
  if (order.pruefen.length) teile.push("## Prüfung", "```bash", ...order.pruefen, "```");
  teile.push(`# A1 – ${title}`, "", LEITSATZ, "", zitat(order.auftrag));
  if (order.hinweis?.trim()) teile.push("", "## Rückmeldung", RÜCKMELDUNG, "", zitat(order.hinweis));
  teile.push("", "## Commit", "```bash", `git commit -m "Firma ${order.id}.${order.runde}: ${title}"`, "```");
  return teile.join("\n");
}

/** Nennt die Befehle, die der Ablauf aus einem solchen Plan stillschweigend als Prüfung übergehen würde. */
export function refusedChecks(pruefen: string[]): string[] {
  const plan = parsePlan(orderPlan({ id: "x", runde: 1, auftrag: "Prüfe", pruefen }));
  const angenommen = new Set(plan.checks);
  return pruefen.filter((befehl) => !angenommen.has(befehl));
}

/** Ein fertiger Plan, dazu die Prüfbefehle des Projekts. Der Text des Plans bleibt, wie er ist. */
export function roomPlan(markdown: string, pruefen: string[]): string {
  if (!pruefen.length) return markdown;
  return ["## Prüfung", "```bash", ...pruefen, "```", "", markdown.replace(/^\uFEFF/, "")].join("\n");
}
