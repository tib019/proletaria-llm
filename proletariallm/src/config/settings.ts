import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { HooksConfig } from "@/runtime/hooks";
import type { McpServerConfig } from "@/runtime/mcp";
import type { PermissionMode } from "@/shared/types";

/** Startbefehl für einen Modellserver auf diesem Rechner, zum Beispiel llama-server */
export interface ModelServer { command: string; args: string[]; env?: Record<string, string> }

/**
 * Settings im Format von Claude Code, gelesen aus (später überschreibt früher, Listen werden zusammengeführt):
 *   ~/.proletaria/settings.json  →  <projekt>/.proletaria/settings.json  →  <projekt>/.proletaria/settings.local.json
 */
export interface ProletariaSettings {
  model?: string;
  /** stub-local | openai-compatible */
  provider?: string;
  /** Base-URL der OpenAI-kompatiblen API */
  baseUrl?: string;
  /** Startet den Server hinter baseUrl bei Bedarf. Gilt nur aus ~/.proletaria/settings.json, nie aus einem Projekt */
  modelServer?: ModelServer;
  /** Denken des Modells: "off" ist bei lokalen Modellen deutlich schneller (REPL: /think on|off) */
  reasoning?: "on" | "off";
  permissions?: { allow?: string[]; deny?: string[]; ask?: string[]; defaultMode?: PermissionMode };
  hooks?: HooksConfig;
  mcpServers?: Record<string, McpServerConfig>;
  env?: Record<string, string>;
  enabledPlugins?: Record<string, boolean>;
  /** Weitere Plugin-Ordner im Claude-Code-Format: ein Plugin selbst oder ein Ordner voller Plugins (~ erlaubt) */
  pluginDirs?: string[];
  /** Plugins aus pluginDirs, deren Hooks und MCP-Server starten dürfen; sonst nur Skills, Agenten und Befehle */
  trustedPlugins?: string[];
  /** Einzelne Skill-Ordner oder Ordner voller Skills, unabhängig von Plugins (~ erlaubt) */
  skillDirs?: string[];
  /** Skills, die immer im System-Prompt stehen (Skill- oder Plugin-Name); die übrigen findet die Suche */
  pinnedSkills?: string[];
  /** eingebauter Schutz vor unumkehrbaren Befehlen (ADR-006), Standard an */
  guard?: { enabled?: boolean };
  /** Skills/Agents/Commands aus ~/.claude und <projekt>/.claude mitlesen, Standard an */
  includeClaudeDirs?: boolean;
  searxngUrl?: string;
  maxTurns?: number;
  /** Modell für Anfragen mit Bildern; so muss das Bildmodul sonst keinen Grafikspeicher belegen */
  visionModel?: string;
  /** Kontextfenster des Modells in Tokens, muss zum Server passen: bei llama-server -c geteilt durch -np (Standard 8192) */
  contextTokens?: number;
  /** Verläufe bestandener Plan-Aufgaben in ~/.proletaria/training sammeln, Standard an */
  collectTraces?: boolean;
  /** Gleichzeitige Aufträge der Firma, 1 bis 4 (Standard 1). Gilt nur aus ~/.proletaria/settings.json */
  firmaSlots?: number;
  /** Zusatz zum System-Prompt */
  appendSystemPrompt?: string;
}

/** Alles außer 2, 3 und 4 heißt: ein Platz. */
export const firmaSlots = (settings?: ProletariaSettings): number =>
  [2, 3, 4].includes(settings?.firmaSlots as number) ? settings!.firmaSlots! : 1;

export function settingsFiles(cwd: string): string[] {
  return [
    join(homedir(), ".proletaria", "settings.json"),
    join(cwd, ".proletaria", "settings.json"),
    join(cwd, ".proletaria", "settings.local.json")
  ];
}

export async function readJson<T>(path: string): Promise<T | undefined> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as T;
  } catch {
    return undefined;
  }
}

export function mergeSettings(base: ProletariaSettings, next: ProletariaSettings): ProletariaSettings {
  const hooks: HooksConfig = { ...(base.hooks ?? {}) };
  for (const [event, matchers] of Object.entries(next.hooks ?? {})) {
    const key = event as keyof HooksConfig;
    hooks[key] = [...(hooks[key] ?? []), ...(matchers ?? [])];
  }
  return {
    ...base,
    ...next,
    permissions: {
      allow: [...(base.permissions?.allow ?? []), ...(next.permissions?.allow ?? [])],
      deny: [...(base.permissions?.deny ?? []), ...(next.permissions?.deny ?? [])],
      ask: [...(base.permissions?.ask ?? []), ...(next.permissions?.ask ?? [])],
      defaultMode: next.permissions?.defaultMode ?? base.permissions?.defaultMode
    },
    hooks,
    mcpServers: { ...(base.mcpServers ?? {}), ...(next.mcpServers ?? {}) },
    env: { ...(base.env ?? {}), ...(next.env ?? {}) },
    enabledPlugins: { ...(base.enabledPlugins ?? {}), ...(next.enabledPlugins ?? {}) },
    guard: { ...(base.guard ?? {}), ...(next.guard ?? {}) },
    // Einmal abgeschaltet bleibt abgeschaltet: Ein Projekt darf das Sammeln nicht gegen den Nutzer einschalten
    collectTraces: [base.collectTraces, next.collectTraces].some((v) => v !== undefined && v !== true) ? false : next.collectTraces ?? base.collectTraces
  };
}

export async function loadSettings(cwd: string): Promise<ProletariaSettings> {
  let merged: ProletariaSettings = {};
  for (const [i, file] of settingsFiles(cwd).entries()) {
    const data = await readJson<ProletariaSettings>(file);
    // Ein Projekt darf kein Programm bestimmen, das beim Start läuft
    if (data && i > 0) delete data.modelServer;
    if (data) merged = mergeSettings(merged, data);
  }
  // .mcp.json im Projekt (Claude-Code-Konvention)
  const projectMcp = await readJson<{ mcpServers?: Record<string, McpServerConfig> }>(join(cwd, ".mcp.json"));
  if (projectMcp?.mcpServers) merged = mergeSettings(merged, { mcpServers: projectMcp.mcpServers });
  return merged;
}
