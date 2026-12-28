import { basename } from "node:path";
import { MAX_PER_ROLE, MAX_ROOMS, OPEN_PROJECT, STYLES, parseFirmPlan, type FirmPlan, type Room } from "./plan";
import type { NewAgent } from "./staff";

export type Ask = (system: string, prompt: string) => Promise<string>;

const FIRM_SYSTEM = `Du richtest eine Firma aus Software-Agenten ein. Antworte nur mit einem JSON-Objekt, ohne Erklärung.

{"name": "<Name der Firma>", "stil": "<stil>", "raeume": [
  {"id": "<id>", "name": "<Name des Raums>", "art": "workspace", "projekt": "<Kennung>", "stellen": [{"rolle": "<rolle>", "anzahl": 1}]},
  {"id": "<id>", "name": "<Name des Raums>", "art": "gemeinschaft", "stellen": []}
]}

Das zeigt nur die Form. Ersetze jeden Platzhalter in <> durch einen echten Wert und übernimm nie einen.

- Lege nur die Räume, Rollen und Anzahlen an, die der Wunsch verlangt. Gemeinschaftsräume nur, wenn der Wunsch sie verlangt.
- Ein Raum heißt wie im Wunsch genannt, sonst wie der Ordner seines Projekts. Kennungen wie P1 sind nie ein Name.
- Ist der Wunsch ganz unbestimmt: ein Raum für P1 mit einem Entwickler.
- stil: ${STYLES.join(", ")}.
- art: workspace für Räume, in denen an einem Projekt gearbeitet wird; gemeinschaft für alle anderen.
- projekt: nur bei workspace, die Kennung aus der Liste der Projekte. Passt keines, schreibe "?". Erfinde keine Kennung und keinen Pfad.
- id: kurz, nur a-z, 0-9 und -, je Raum eindeutig.
- rolle: ein Wort in Kleinbuchstaben, z. B. entwickler, tester, gestalter. anzahl: 1 bis ${MAX_PER_ROLE}. Höchstens ${MAX_ROOMS} Räume.
- Gibt es die Firma schon, übernimm alles, was der Wunsch nicht ändert, samt id. Antworte immer mit der ganzen Firma.`;

const HIRE_SYSTEM = `Du schlägst eine neue Person für eine Firma aus Software-Agenten vor. Antworte nur mit einem JSON-Objekt, ohne Erklärung.

{"name": "<Vorname>", "rolle": "<rolle>", "raum": "<Kennung>", "beschreibung": "<Beschreibung>"}

Das zeigt nur die Form. Ersetze jeden Platzhalter in <> durch einen echten Wert und übernimm nie einen.

- name: ein Vorname, den es in der Firma noch nicht gibt.
- rolle: ein Wort in Kleinbuchstaben. Wer Arbeit anderer prüfen soll, heißt tester.
- raum: eine der genannten Kennungen.
- beschreibung: zwei bis fünf Sätze in der Du-Form: Aufgabe, worauf es ankommt, was zu lassen ist.`;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Aus dem Beispiel abgeschrieben statt ausgefüllt. */
const platzhalter = (werte: unknown[]) => werte.filter((w): w is string => typeof w === "string" && /[<>]/.test(w)).map((w) => `Platzhalter nicht ersetzt: ${w}.`);

/** Liest das JSON aus einer Antwort, vom ersten { bis zum letzten }; sonst undefined. */
export function jsonIn(answer: string): unknown {
  const start = answer.indexOf("{");
  const end = answer.lastIndexOf("}");
  if (start < 0 || end <= start) return undefined;
  try { return JSON.parse(answer.slice(start, end + 1)); } catch { return undefined; }
}

/** Fragt das Modell, prüft die Antwort und lässt sie genau einmal mit den Fehlern nachbessern. */
async function once(ask: Ask, system: string, prompt: string, check: (raw: unknown) => string[]): Promise<unknown> {
  const first = await ask(system, prompt);
  const firstRaw = jsonIn(first);
  const errors = check(firstRaw);
  if (!errors.length) return firstRaw;
  const reply = await ask(system, [prompt, `Deine letzte Antwort: ${first.slice(0, 6000)}`, "Daran ist falsch:", ...errors.map((f) => `- ${f}`)].join("\n"));
  const raw = jsonIn(reply);
  const rest = check(raw);
  if (rest.length) throw new Error(`Das Modell hat keinen brauchbaren Vorschlag geliefert: ${rest.join(" ")}`);
  return raw;
}

/** Projekte mit Kennungen, damit das Modell keine Pfade erfinden kann. */
const kennungen = (projects: string[]) => new Map(projects.map((pfad, i) => [pfad, `P${i + 1}`]));

function firmPrompt(wunsch: string, current: FirmPlan | undefined, projects: string[]): string {
  const teile: string[] = projects.map((pfad, i) => `P${i + 1}: ${basename(pfad)} (${pfad})`);
  if (current) {
    const k = kennungen(projects);
    const codiert: FirmPlan = { ...current, raeume: current.raeume.map((r) => {
      const projekt = r.projekt !== undefined ? (k.get(r.projekt) ?? OPEN_PROJECT) : undefined;
      return { ...r, ...(projekt ? { projekt } : { projekt: undefined }) };
    }) };
    teile.push(`Die Firma heute: ${JSON.stringify(codiert)}`);
  }
  teile.push(`Wunsch: ${wunsch}`);
  return teile.join("\n");
}

/** Tauscht die Kennungen der Projekte durch die Ordner aus; alles andere bleibt offen. */
function entkennunge(projects: string[], raw: unknown): unknown {
  const k = new Map(projects.map((pfad, i) => [`P${i + 1}`, pfad]));
  const obj = isObject(raw) ? raw : {};
  const list = Array.isArray(obj.raeume) ? obj.raeume : [];
  const raeume = list.map((item: unknown) => {
    const room = isObject(item) ? { ...item } : {};
    if (room.art === "workspace") {
      const kennung = typeof room.projekt === "string" ? room.projekt : "";
      room.projekt = k.has(kennung) ? k.get(kennung) : OPEN_PROJECT;
    } else {
      delete room.projekt;
    }
    return room;
  });
  return { ...obj, raeume };
}

export async function proposeFirm(ask: Ask, options: { wunsch: string; current?: FirmPlan; projects: string[] }): Promise<FirmPlan> {
  const { wunsch, current, projects } = options;
  const check = (r: unknown) => {
    const firma = isObject(r) ? r : {};
    const namen = (Array.isArray(firma.raeume) ? firma.raeume : []).map((room: unknown) => (isObject(room) ? room.name : undefined));
    return [...parseFirmPlan(entkennunge(projects, r), [...projects, OPEN_PROJECT]).errors, ...platzhalter([firma.name, ...namen])];
  };
  const raw = await once(ask, FIRM_SYSTEM, firmPrompt(wunsch, current, projects), check);
  const plan = parseFirmPlan(entkennunge(projects, raw), [...projects, OPEN_PROJECT]).plan!;
  return plan;
}

function checkAgent(raeume: Room[], namen: string[]): (raw: unknown) => string[] {
  const workspace = raeume.filter((r) => r.art === "workspace");
  return (raw) => {
    const errors: string[] = [];
    const person = isObject(raw) ? raw : {};
    const name = typeof person.name === "string" ? person.name.trim() : "";
    if (!name) errors.push("name fehlt.");
    else if (namen.some((n) => n.toLowerCase() === name.toLowerCase())) errors.push(`name ist schon vergeben: ${name}.`);
    const rolle = typeof person.rolle === "string" ? person.rolle.trim() : "";
    if (!rolle) errors.push("rolle fehlt.");
    if (typeof person.beschreibung !== "string" || !person.beschreibung.trim()) errors.push("beschreibung fehlt.");
    const raum = typeof person.raum === "string" ? person.raum : "";
    if (!workspace.some((r) => r.id === raum)) errors.push(`raum unbekannt: ${raum}. Möglich: ${workspace.map((r) => r.id).join(", ")}.`);
    return [...errors, ...platzhalter([name, rolle])];
  };
}

export async function proposeAgent(ask: Ask, options: { satz: string; raeume: Room[]; namen: string[] }): Promise<NewAgent> {
  const { satz, raeume, namen } = options;
  const workspace = raeume.filter((r) => r.art === "workspace");
  const prompt = [
    ...workspace.map((r) => `${r.id}: ${r.name}`),
    `Schon da: ${namen.join(", ")}`,
    `Satz: ${satz}`
  ].join("\n");
  const raw = await once(ask, HIRE_SYSTEM, prompt, checkAgent(raeume, namen));
  const person = isObject(raw) ? raw : {};
  return {
    name: typeof person.name === "string" ? person.name.trim() : "",
    rolle: typeof person.rolle === "string" ? person.rolle.trim().toLowerCase() : "",
    raum: typeof person.raum === "string" ? person.raum : "",
    beschreibung: typeof person.beschreibung === "string" ? person.beschreibung.trim() : ""
  };
}
