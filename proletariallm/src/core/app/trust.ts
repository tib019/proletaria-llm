import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, realpath, rename, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative } from "node:path";
import { folderKey } from "@/client/desktop/instance";
import { readJson, type ProletariaSettings } from "@/config/settings";
import { createPersistencePaths } from "@/persistence/storage/paths";
import { resolvePath } from "@/runtime/tools/core/util";

export type AskTrust = (folder: string, reasons: string[]) => Promise<boolean>;
/** Grund in Worten → Fingerabdruck dessen, was dahintersteht */
type Powers = Record<string, string>;

const STATE = "bringt einen gespeicherten Stand mit (Verlauf, Rechte, Modellserver)";
const filled = (value: unknown) => typeof value === "object" && value !== null && Object.keys(value).length > 0;
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 32);

/** Alle Dateien unter dir mit Inhalt, auch über Verknüpfungen: Der Plugin-Lader folgt ihnen ebenfalls. */
async function contents(dir: string, seen = new Set<string>()): Promise<string[]> {
  const real = await realpath(dir).catch(() => undefined);
  if (!real || seen.has(real)) return [];
  seen.add(real);
  const found: string[] = [];
  for (const name of (await readdir(dir).catch(() => [])).sort()) {
    const path = join(dir, name);
    const info = await stat(path).catch(() => undefined);
    if (info?.isDirectory()) found.push(...(await contents(path, seen)));
    else if (info?.isFile()) found.push(path, createHash("sha256").update(await readFile(path).catch(() => "")).digest("hex"));
  }
  return found;
}

/** Was ein Ordner beim Öffnen auslöst oder lockert, in Worten für die Rückfrage. */
export async function folderPowers(cwd: string, home = homedir()): Promise<Powers> {
  const read = (...path: string[]) => readJson<ProletariaSettings>(join(cwd, ...path));
  // Im Benutzerordner sind settings.json und plugins die des Nutzers selbst
  const own = folderKey(cwd) === folderKey(home);
  const settings = (await Promise.all([own ? undefined : read(".proletaria", "settings.json"), read(".proletaria", "settings.local.json")])).filter((s) => s !== undefined && s !== null);
  const mcp = await read(".mcp.json");
  const pluginRoot = join(cwd, ".proletaria", "plugins");
  const plugins = own ? [] : await readdir(pluginRoot).catch(() => []);
  // Plugin-Ordner außerhalb des Projekts bringt das Projekt nicht mit, dort zählt nur der Verweis
  const inside = settings.flatMap((s) => (Array.isArray(s.pluginDirs) ? s.pluginDirs : [])).map((dir) => resolvePath(cwd, dir)).filter((dir) => {
    const path = relative(cwd, dir);
    return !path.startsWith("..") && !isAbsolute(path);
  });
  const some = (test: (s: ProletariaSettings) => unknown) => settings.some((s) => Boolean(test(s)));
  const pick = (part: (s: ProletariaSettings) => unknown) => settings.map((s) => part(s) ?? null);
  const enables = (s: ProletariaSettings) => Object.values(s.enabledPlugins ?? {}).includes(true);

  const powers: Array<[boolean, string, () => unknown]> = [
    [some((s) => filled(s.hooks)), "führt eigene Befehle aus (Hooks)", () => pick((s) => s.hooks)],
    [some((s) => filled(s.mcpServers)) || filled(mcp?.mcpServers), "startet eigene Programme (MCP-Server)", () => [pick((s) => s.mcpServers), mcp?.mcpServers ?? null]],
    [plugins.length > 0 || some((s) => filled(s.pluginDirs) || filled(s.trustedPlugins) || enables(s)), "bringt Plugins mit oder schaltet sie ein",
      async () => [pick((s) => [s.pluginDirs, s.trustedPlugins, s.enabledPlugins]), await Promise.all([...(own ? [] : [pluginRoot]), ...inside].map((dir) => contents(dir)))]],
    [some((s) => filled(s.env)), "setzt Umgebungswerte", () => pick((s) => s.env)],
    [some((s) => filled(s.permissions?.allow) || !["default", "plan", undefined].includes(s.permissions?.defaultMode) || s.guard?.enabled === false), "lockert die Rechte des Agenten",
      () => pick((s) => [s.permissions?.allow, s.permissions?.defaultMode, s.guard])],
    [some((s) => s.provider || s.baseUrl || s.searxngUrl), "wählt einen anderen Modellserver oder Suchdienst", () => pick((s) => [s.provider, s.baseUrl, s.searxngUrl])],
    // Den Stand ändert das Programm laufend selbst, ein Fingerabdruck würde jedes Mal neu fragen
    [await stat(createPersistencePaths(cwd).appStateFile).then(() => true, () => false), STATE, () => STATE]
  ];
  const result: Powers = {};
  for (const [present, text, content] of powers) if (present) result[text] = digest(await content());
  return result;
}

type Store = Record<string, Powers | string[]>;
const readStore = async (file: string): Promise<Store> => (await readFile(file, "utf8").then((t) => JSON.parse(t) as Store).catch(() => undefined)) ?? {};

/** Ganz oder gar nicht: Mehrere Programme schreiben hier, und eine halbe Datei verlöre alle Zusagen. */
async function writeStore(file: string, key: string, powers: Powers): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  await writeFile(temp, JSON.stringify({ ...(await readStore(file)), [key]: powers }, null, 2));
  for (let attempt = 0; ; attempt += 1) {
    try { return await rename(temp, file); }
    // Windows verweigert das Ersetzen, solange ein anderes Programm die Datei gerade liest
    catch (error) { if (attempt >= 20) throw error; await Bun.sleep(25); }
  }
}

/** Fragt einmal je Ordner, und wieder, sobald etwas Neues dazukommt oder sich der Inhalt ändert. */
export async function ensureTrust(folder: string, ask: AskTrust, file = join(homedir(), ".proletaria", "trusted.json")): Promise<boolean> {
  const key = folderKey(folder);
  const stored = (await readStore(file))[key] ?? {};
  // Früher standen hier nur die Gründe ohne Fingerabdruck. Davon gilt nur der Stand weiter.
  const known: Powers = Array.isArray(stored) ? (stored.includes(STATE) ? { [STATE]: digest(STATE) } : {}) : stored;
  const powers = await folderPowers(folder);
  const fresh = Object.keys(powers).filter((power) => known[power] !== powers[power]);
  if (fresh.length && !(await ask(folder, fresh))) return false;
  // Einen Stand legt das Programm ab jetzt selbst an
  if (fresh.length || !known[STATE]) await writeStore(file, key, { ...known, ...powers, [STATE]: digest(STATE) });
  return true;
}

export class UntrustedFolder extends Error {
  constructor() { super("Der Ordner wurde nicht geöffnet, weil du ihm nicht vertraust."); }
}
