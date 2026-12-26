import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { readJson, type ProletariaSettings } from "@/config/settings";
import { createPersistencePaths } from "@/persistence/storage/paths";
import { folderKey } from "./instance";

const STATE = "bringt einen gespeicherten Stand mit (Verlauf, Rechte, Modellserver)";
const filled = (value: unknown) => typeof value === "object" && value !== null && Object.keys(value).length > 0;

/** Was ein Ordner beim Öffnen auslöst oder lockert, in Worten für die Rückfrage. */
export async function folderPowers(cwd: string): Promise<string[]> {
  const read = (...path: string[]) => readJson<ProletariaSettings>(join(cwd, ...path));
  const settings = (await Promise.all([read(".proletaria", "settings.json"), read(".proletaria", "settings.local.json")])).filter((s) => s !== undefined && s !== null);
  const mcp = await read(".mcp.json");
  const plugins = await readdir(join(cwd, ".proletaria", "plugins")).catch(() => []);
  const some = (test: (s: ProletariaSettings) => unknown) => settings.some((s) => Boolean(test(s)));
  const powers: Array<[boolean, string]> = [
    [some((s) => filled(s.hooks)), "führt eigene Befehle aus (Hooks)"],
    [some((s) => filled(s.mcpServers)) || filled(mcp?.mcpServers), "startet eigene Programme (MCP-Server)"],
    [plugins.length > 0 || some((s) => filled(s.pluginDirs) || filled(s.trustedPlugins)), "bringt Plugins mit"],
    [some((s) => filled(s.env)), "setzt Umgebungswerte"],
    [some((s) => filled(s.permissions?.allow) || !["default", "plan", undefined].includes(s.permissions?.defaultMode) || s.guard?.enabled === false), "lockert die Rechte des Agenten"],
    [some((s) => s.provider || s.baseUrl || s.searxngUrl), "wählt einen anderen Modellserver oder Suchdienst"],
    [await stat(createPersistencePaths(cwd).appStateFile).then(() => true, () => false), STATE]
  ];
  return powers.flatMap(([present, text]) => (present ? [text] : []));
}

/** Fragt einmal je Ordner, und wieder, sobald etwas Neues dazukommt. */
export async function ensureTrust(folder: string, ask: (folder: string, reasons: string[]) => Promise<boolean>, file = join(homedir(), ".proletaria", "trusted.json")): Promise<boolean> {
  const trusted = (await readFile(file, "utf8").then((t) => JSON.parse(t) as Record<string, string[]>).catch(() => undefined)) ?? {};
  const key = folderKey(folder);
  const known = trusted[key] ?? [];
  const fresh = (await folderPowers(folder)).filter((power) => !known.includes(power));
  if (fresh.length && !(await ask(folder, fresh))) return false;
  // Einen Stand legt das Programm ab jetzt selbst an
  const all = [...new Set([...known, ...fresh, STATE])];
  if (all.length > known.length) {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify({ ...trusted, [key]: all }, null, 2));
  }
  return true;
}
