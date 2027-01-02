/** Plan im Format "# T03 – Titel" mit gemeinsamen Regeln davor. Alles wird wörtlich weitergegeben. */
export interface PlanTask {
  id: string;
  title: string;
  body: string;
  /** aus "git add …": nur diese Dateien oder Ordner darf die Aufgabe ändern */
  files: string[];
  commitMessage?: string;
  /** aus "Tests 45 passed" */
  expectedTests?: number;
  /** Code, der nach der Aufgabe wörtlich in den Dateien stehen muss */
  requiredCode: string[];
  checks: string[];
  /** aus „Braucht: …“, ohne Zeile undefined, bei „nichts“ leer; Unlesbares bleibt stehen und fällt in planNeeds auf */
  braucht?: string[];
}
export interface Plan { rules: string; checks: string[]; tasks: PlanTask[] }

export const commitMessage = (task: PlanTask) => task.commitMessage ?? `feat: ${task.id} ${task.title}`;
/** So zeigt git den ersten Absatz einer Nachricht in %s. Daran gilt eine Aufgabe als erledigt. */
export const commitSubject = (task: PlanTask) => commitMessage(task).trim().split(/\n\s*\n/)[0].replace(/\s*\n\s*/g, " ");

const RUNNERS = /^(npx|npm|pnpm|yarn|bun|node|python|py|pytest|uv|ruff|cargo|go|dotnet|mvn|gradle|make)\b/;
interface Fence { lang: string; code: string; lead: string; heading: string }

/** Zeilen mit Kennzeichen, ob sie in einem Codeblock liegen: "# Kommentar" in bash ist keine Überschrift. */
function scan(text: string): Array<{ line: string; fenced: boolean }> {
  let fence: string | undefined;
  return text.split("\n").map((line) => {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      if (mark && mark[0] === fence[0] && mark.length >= fence.length && line.trim() === mark) fence = undefined;
      return { line, fenced: true };
    }
    if (mark) { fence = mark; return { line, fenced: true }; }
    return { line, fenced: false };
  });
}

function fences(text: string): Fence[] {
  const result: Fence[] = [];
  let open: { lang: string; lines: string[] } | undefined;
  let lead = "";
  let heading = "";
  for (const { line, fenced } of scan(text)) {
    if (!fenced) {
      if (/^#{1,6}\s/.test(line)) heading = line.replace(/^#+\s*/, "");
      if (line.trim()) lead = line.trim();
      continue;
    }
    if (!open) { open = { lang: line.replace(/^\s*[`~]+/, "").trim().toLowerCase(), lines: [] }; continue; }
    if (/^\s*(`{3,}|~{3,})\s*$/.test(line)) { result.push({ lang: open.lang, code: open.lines.join("\n"), lead, heading }); open = undefined; continue; }
    open.lines.push(line);
  }
  return result;
}

const SHELL = new Set(["bash", "sh", "shell", "powershell", "ps1", "cmd", "console"]);

/** Nur einfache Prüfbefehle ohne Verkettung, nichts, was installiert. */
function checkCommands(blocks: Fence[]): string[] {
  return blocks
    .filter((b) => SHELL.has(b.lang) && /prüf|pruef|check|test/i.test(b.heading))
    .flatMap((b) => b.code.split("\n"))
    .map((l) => l.replace(/\s+#.*$/, "").trim())
    .filter((l) => RUNNERS.test(l) && !/[;&|<>`$(){}]/.test(l) && !/\b(install|add|publish|dev|start|watch)\b/.test(l));
}

/** Auch fett, klein oder als Listenpunkt; der Doppelpunkt muss direkt am Wort stehen. */
const NEEDS_LINE = /^(?:[-*+]\s+)?(?:\*\*braucht:\*\*|\*\*braucht\*\*:|braucht:)(.*)$/i;

/** Zeilen „Braucht: …“ außerhalb von Codeblöcken; bekannte Kennungen in der Schreibweise der Überschrift. */
function needsLines(body: string, ids: string[]): string[] | undefined {
  const found = scan(body).flatMap(({ line, fenced }) => fenced ? [] : NEEDS_LINE.exec(line)?.[1].trim() ?? []);
  if (!found.length) return undefined;
  return found.flatMap((value) => /^nichts$/i.test(value) ? [] : value.split(",").map((part) => {
    const name = part.trim();
    return ids.find((id) => id.toLowerCase() === name.toLowerCase()) ?? name;
  }));
}

/** „Suche:“, „**2a** Neue Kategorien. Suche:“, „Suche (eine Zeile):“, „Vorher:“ … */
export function isSearchLead(lead: string): boolean {
  return /(^|[\s.*:])(suche|such|search|find|vorher|bisher|alt|before)\b/i.test(lead) && !/ersetze|durch|replace|neue datei|new file/i.test(lead);
}

export function parsePlan(markdown: string): Plan {
  const lines = scan(markdown.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n"));
  const heads = lines.flatMap(({ line, fenced }, index) => {
    const m = fenced ? null : /^#{1,3}\s+([A-Z]{1,3}\d+)\s*[–—:.-]\s*(.+)$/.exec(line);
    return m ? [{ index, id: m[1], title: m[2].trim() }] : [];
  });
  const slice = (from: number, to: number) => lines.slice(from, to).map((l) => l.line).join("\n").replace(/\n-{3,}\s*$/, "").trim();
  const rules = slice(0, heads[0]?.index ?? lines.length);
  const tasks = heads.map((head, i): PlanTask => {
    const body = slice(head.index, heads[i + 1]?.index ?? lines.length);
    const blocks = fences(body);
    const git = blocks.filter((b) => SHELL.has(b.lang)).map((b) => b.code).join("\n");
    const files = [...git.matchAll(/^\s*git add\s+(.+)$/gm)].flatMap((m) => m[1].trim().split(/\s+/)).filter((f) => !f.startsWith("-") && f !== ".").map((f) => f.replace(/^["']|["']$/g, ""));
    // Zitate sind fremder Text, etwa ein eingefügtes Testprotokoll
    const expected = [...body.replace(/^ *>.*$/gm, "").matchAll(/Tests\s+(\d+)\s+passed/g)].at(-1)?.[1];
    return {
      id: head.id, title: head.title, body, files,
      braucht: needsLines(body, heads.map((h) => h.id)),
      commitMessage: /^\s*git commit\s+-m\s+(["'])([\s\S]+?)\1/m.exec(git)?.[2],
      expectedTests: expected ? Number(expected) : undefined,
      requiredCode: blocks
        .filter((b) => b.lang && !SHELL.has(b.lang) && !["text", "txt", "diff", "md", "markdown"].includes(b.lang))
        // Suchtext wird ersetzt und steht danach nicht mehr da – egal, wo „Suche“ in der Zeile davor steht
        .filter((b) => !isSearchLead(b.lead) && !/^\s*(\/\/\s*)?(\.\.\.|…)\s*$/m.test(b.code))
        .map((b) => b.code),
      checks: checkCommands(blocks)
    };
  });
  return { rules, checks: checkCommands(fences(rules)), tasks };
}

/** "T04", "T04-T06", "4-6" oder leer für alle. Mit Buchstaben zählt die Reihenfolge im Plan: „A2-B1“ meint nicht A1. */
export function selectTasks(tasks: PlanTask[], range?: string): PlanTask[] {
  if (!range) return tasks;
  const split = (id: string) => { const m = /([a-z]*)\s*(\d+)/i.exec(id); return { letters: m?.[1].toUpperCase() ?? "", n: Number(m?.[2]) }; };
  const [from, to = from] = range.split("-").map(split);
  if (!Number.isFinite(from.n) || !Number.isFinite(to.n)) return [];
  if (!from.letters) return tasks.filter((t) => { const { n } = split(t.id); return n >= from.n && n <= to.n; });
  const end = { letters: to.letters || from.letters, n: to.n };
  const is = (want: typeof from) => (t: PlanTask) => { const id = split(t.id); return id.letters === want.letters && id.n === want.n; };
  const [first, last] = [tasks.findIndex(is(from)), tasks.findLastIndex(is(end))];
  if (first >= 0 && last >= 0) return tasks.slice(first, last + 1);
  // „T02-T09“ in einem Plan bis T05
  return from.letters === end.letters ? tasks.filter((t) => { const id = split(t.id); return id.letters === from.letters && id.n >= from.n && id.n <= end.n; }) : [];
}

const squeeze = (code: string) => code.replace(/\r\n/g, "\n").split("\n").map((l) => l.trim()).filter(Boolean).join("\n");

/** Codeblöcke aus dem Plan, die in keiner der Dateien wörtlich stehen (Einrückung und Leerzeilen egal). */
export function missingCode(required: string[], contents: string[]): string[] {
  const haystack = contents.map(squeeze);
  return required.filter((code) => squeeze(code) && !haystack.some((h) => h.includes(squeeze(code))));
}
