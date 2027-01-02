import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { folderKey } from "@/client/desktop/instance";
import { refusedChecks } from "./order";

export interface ProjectSetup {
  einrichten: string;
  pruefen: string[];
  /** Prüfbefehle laufen nie gleichzeitig, zum Beispiel bei festen Ports */
  einzeln?: boolean;
}

/** Einrichtungsbefehl und Prüfbefehle je Projekt, in einer Datei gesammelt. */
export class ProjectSetups {
  constructor(private readonly file: string) {}

  async get(folder: string): Promise<ProjectSetup> {
    const saved = (await this.load())[folderKey(folder)] ?? { einrichten: "", pruefen: [] };
    return { ...saved, einzeln: saved.einzeln === true };
  }

  async set(folder: string, setup: ProjectSetup): Promise<void> {
    const einrichten = setup.einrichten.trim();
    if (einrichten && /\n/.test(einrichten)) throw new Error("Zum Einrichten gehört genau ein Befehl.");
    const pruefen = setup.pruefen.map((b) => b.trim()).filter(Boolean);
    const abgelehnt = refusedChecks(pruefen);
    if (abgelehnt.length) throw new Error(`Diese Prüfbefehle laufen im Ablauf nicht: ${abgelehnt.join(", ")}. Möglich sind einfache Befehle ohne Verkettung, zum Beispiel „bun test“.`);
    const alle = await this.load();
    alle[folderKey(folder)] = { einrichten, pruefen, einzeln: setup.einzeln === true };
    await this.save(alle);
  }

  /** Fehlt die Datei, ist alles leer. Ist sie kaputt, wird gemeldet – und nicht überschrieben. */
  private async load(): Promise<Record<string, ProjectSetup>> {
    const raw = await readFile(this.file, "utf8").catch((error: NodeJS.ErrnoException) => { if (error.code === "ENOENT") return undefined; throw error; });
    if (raw === undefined) return {};
    let saved: unknown;
    try { saved = JSON.parse(raw); } catch { throw new Error(`Projekteinstellungen nicht lesbar: ${this.file}`); }
    if (typeof saved !== "object" || saved === null || Array.isArray(saved)) throw new Error(`Projekteinstellungen nicht lesbar: ${this.file}`);
    return saved as Record<string, ProjectSetup>;
  }

  private async save(alle: Record<string, ProjectSetup>): Promise<void> {
    await mkdir(dirname(this.file), { recursive: true });
    // Erst daneben, dann umbenennen: ein Absturz hinterlässt keine halbe Datei
    await writeFile(`${this.file}.tmp`, JSON.stringify(alle, null, 2));
    await rename(`${this.file}.tmp`, this.file);
  }
}
