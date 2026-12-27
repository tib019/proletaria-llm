import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import type { HookMatcher, HooksConfig } from "@/runtime/hooks";
import type { McpServerConfig } from "@/runtime/mcp";

/** Plugin im Claude-Code-Format: <root>/.claude-plugin/plugin.json (oder plugin.json) plus skills/, commands/, agents/, hooks/hooks.json, .mcp.json */
export interface LoadedPlugin {
  name: string;
  version?: string;
  description?: string;
  root: string;
  skillsDir: string;
  commandsDir: string;
  agentsDir: string;
  hooks: HooksConfig;
  mcpServers: Record<string, McpServerConfig>;
}

async function readJson<T>(path: string): Promise<T | undefined> {
  try { return JSON.parse(await readFile(path, "utf8")) as T; } catch { return undefined; }
}

function substitute<T>(value: T, root: string): T {
  // Als JSON-Text maskiert: Die Backslashes eines Windows-Pfads machten das Ergebnis sonst unlesbar
  const escaped = JSON.stringify(root).slice(1, -1);
  return JSON.parse(JSON.stringify(value).replaceAll("${CLAUDE_PLUGIN_ROOT}", () => escaped).replaceAll("${PLUGIN_ROOT}", () => escaped)) as T;
}

interface Manifest { name?: string; version?: string; description?: string; hooks?: string | HooksConfig; mcpServers?: string | Record<string, McpServerConfig> }

async function loadPrograms(root: string, manifest: Manifest): Promise<Pick<LoadedPlugin, "hooks" | "mcpServers">> {
  let hooks: HooksConfig = {};
  const hooksFile = typeof manifest.hooks === "string" ? join(root, manifest.hooks) : join(root, "hooks", "hooks.json");
  const hooksJson = typeof manifest.hooks === "object" ? { hooks: manifest.hooks } : await readJson<{ hooks?: HooksConfig }>(hooksFile);
  if (hooksJson?.hooks) {
    for (const [event, matchers] of Object.entries(hooksJson.hooks)) {
      hooks[event as keyof HooksConfig] = (matchers as HookMatcher[]).map((m) => ({ ...m, pluginRoot: root }));
    }
  }

  const mcpFile = typeof manifest.mcpServers === "string" ? join(root, manifest.mcpServers) : join(root, ".mcp.json");
  const mcpJson = typeof manifest.mcpServers === "object" ? { mcpServers: manifest.mcpServers } : await readJson<{ mcpServers?: Record<string, McpServerConfig> }>(mcpFile);
  const mcpServers = substitute(mcpJson?.mcpServers ?? {}, root);

  return { hooks, mcpServers };
}

/** programs false: Hooks und MCP-Server werden nicht einmal gelesen */
export async function loadPlugin(root: string, programs = true): Promise<LoadedPlugin | undefined> {
  const manifest =
    (await readJson<Manifest>(join(root, ".claude-plugin", "plugin.json"))) ??
    (await readJson<Manifest>(join(root, "plugin.json")));
  if (!manifest) return undefined;
  const name = manifest.name ?? root.split(/[\\/]/).pop()!;

  const { hooks, mcpServers } = programs ? await loadPrograms(root, manifest) : { hooks: {}, mcpServers: {} };

  return {
    name,
    version: manifest.version,
    description: manifest.description,
    root,
    skillsDir: join(root, "skills"),
    commandsDir: join(root, "commands"),
    agentsDir: join(root, "agents"),
    hooks,
    mcpServers
  };
}

/** Lädt alle Plugins aus den Plugin-Verzeichnissen; enabledPlugins[name] === false schaltet eines ab. */
export async function discoverPlugins(dirs: string[], enabled: Record<string, boolean> = {}, programs: (root: string) => boolean = () => true): Promise<LoadedPlugin[]> {
  const plugins: LoadedPlugin[] = [];
  for (const dir of dirs) {
    const self = await loadPlugin(dir, programs(dir));
    if (self) {
      if (enabled[self.name] !== false) plugins.push(self);
      continue;
    }
    let entries: string[];
    try { entries = await readdir(dir); } catch { continue; }
    for (const entry of entries) {
      const root = join(dir, entry);
      try { if (!(await stat(root)).isDirectory()) continue; } catch { continue; }
      const plugin = await loadPlugin(root, programs(root));
      if (plugin && enabled[plugin.name] !== false) plugins.push(plugin);
    }
  }
  return plugins;
}

/**
 * Fremde Plugin-Ordner (settings.pluginDirs). Hooks und MCP-Server führen Programme aus und
 * werden nur für ausdrücklich vertraute Plugins übernommen. Bei gleichem Namen gewinnt das letzte
 * (Versionsordner eines Plugin-Caches).
 */
export async function discoverExternalPlugins(
  dirs: string[],
  enabled: Record<string, boolean> = {},
  trusted: string[] = []
): Promise<LoadedPlugin[]> {
  const byName = new Map<string, LoadedPlugin>();
  for (const plugin of await discoverPlugins(dirs, enabled)) {
    byName.set(plugin.name, trusted.includes(plugin.name) ? plugin : { ...plugin, hooks: {}, mcpServers: {} });
  }
  return [...byName.values()];
}
