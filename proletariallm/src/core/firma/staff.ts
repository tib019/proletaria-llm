import { appendFile, mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

export interface NewAgent { name: string; rolle: string; raum: string; beschreibung: string }
export interface Agent extends NewAgent { id: string }
export interface RecordEntry { auftrag: string; ergebnis: "bestanden" | "gescheitert" | "angehalten"; nachbesserungen: number; dauerMs: number; einwaende: string[]; at: number }
export interface RecordSummary { auftraege: number; quote: number | null; nachbesserungen: number }
/** Darunter sagt eine Quote nichts aus. */
export const MIN_JOBS_FOR_RATE = 5;
export const MAX_NOTES_CHARS = 6000;

const read = (path: string) => readFile(path, "utf8").catch((error: NodeJS.ErrnoException) => { if (error.code === "ENOENT") return ""; throw error; });

export class Staff {
  constructor(private readonly root: string) {}

  private dir(id: string): string {
    if (!/^[a-f0-9]{8}$/.test(id)) throw new Error(`Ungültige Agenten-Kennung: ${id}`);
    return join(this.root, "agenten", id);
  }

  async hire(agent: NewAgent): Promise<Agent> {
    if (!agent.name.trim() || !agent.rolle.trim()) throw new Error("Name und Rolle fehlen.");
    const hired: Agent = { ...agent, id: crypto.randomUUID().slice(0, 8) };
    await mkdir(this.dir(hired.id), { recursive: true });
    await writeFile(join(this.dir(hired.id), "agent.json"), JSON.stringify(hired, null, 2));
    return hired;
  }

  async list(): Promise<Agent[]> {
    const ids = await readdir(join(this.root, "agenten")).catch(() => [] as string[]);
    const agents = await Promise.all(ids.map(async (id) => {
      try { return JSON.parse(await readFile(join(this.dir(id), "agent.json"), "utf8")) as Agent; } catch { return undefined; }
    }));
    return agents.filter((a): a is Agent => typeof a?.id === "string" && typeof a.name === "string").sort((a, b) => a.name.localeCompare(b.name, "de"));
  }

  async fire(id: string): Promise<void> {
    await mkdir(join(this.root, "archiv"), { recursive: true });
    await rename(this.dir(id), join(this.root, "archiv", id));
  }

  async move(id: string, raum: string): Promise<void> {
    const file = join(this.dir(id), "agent.json");
    await writeFile(file, JSON.stringify({ ...(JSON.parse(await readFile(file, "utf8")) as Agent), raum }, null, 2));
  }

  notes(id: string): Promise<string> { return read(join(this.dir(id), "notizen.md")); }

  async setNotes(id: string, text: string): Promise<void> {
    if (text.length > MAX_NOTES_CHARS) throw new Error(`Notizen zu lang, höchstens ${MAX_NOTES_CHARS} Zeichen.`);
    await writeFile(join(this.dir(id), "notizen.md"), text);
  }

  async record(id: string, entry: RecordEntry): Promise<void> {
    // Neue Zeile zuerst: Nach einem Absturz klebt der Eintrag sonst an der halben Zeile davor
    await appendFile(join(this.dir(id), "akte.jsonl"), `\n${JSON.stringify(entry)}\n`);
  }

  async records(id: string): Promise<RecordEntry[]> {
    return (await read(join(this.dir(id), "akte.jsonl"))).split("\n").flatMap((line) => {
      // Ein Absturz kann die letzte Zeile halb hinterlassen
      try { return line ? [JSON.parse(line) as RecordEntry] : []; } catch { return []; }
    });
  }
}

export function summarize(entries: RecordEntry[]): RecordSummary {
  const counted = entries.filter((e) => e.ergebnis !== "angehalten");
  const passed = counted.filter((e) => e.ergebnis === "bestanden").length;
  return {
    auftraege: counted.length,
    quote: counted.length < MIN_JOBS_FOR_RATE ? null : passed / counted.length,
    nachbesserungen: counted.reduce((sum, e) => sum + e.nachbesserungen, 0)
  };
}
