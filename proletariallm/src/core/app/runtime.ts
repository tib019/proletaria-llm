import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, relative } from "node:path";
import { createAppState } from "@/state/app";
import { createSessionState } from "@/state/session";
import { createStore } from "@/state/store";
import { createImageStore, type ImageStore } from "@/core/images";
import { createRuntimeContext } from "@/core/context";
import { findGitRoot } from "@/core/context/git";
import { OpenAICompatibleAdapter, StubProviderAdapter } from "@/provider/adapters";
import { createProviderRegistry } from "@/provider/registry";
import {
  createCoreTools,
  createToolRegistry,
  createToolServices,
  type ToolDefinition,
  type ToolRegistry,
  type ToolServices
} from "@/runtime/tools";
import { HookEngine, destructiveActionGuard } from "@/runtime/hooks";
import { describeSelf } from "./self";
import { killTree } from "@/runtime/tools/core/bashTool";
import {
  createSkillLookup,
  discoverMarkdownDefinitions,
  discoverSkills,
  searchSkills,
  splitSkills,
  clip,
  type MarkdownDefinition,
  type SkillSource
} from "@/runtime/skills";
import { discoverExternalPlugins, discoverPlugins, type LoadedPlugin } from "@/runtime/plugins";
import { programFilter } from "@/runtime/extensions/install";
import { resolvePath } from "@/runtime/tools/core/util";
import { urlsFromText } from "@/runtime/web/urls";
import { connectMcpServers, type McpClient, type McpServerConfig } from "@/runtime/mcp";
import { loadSettings, type ProletariaSettings } from "@/config/settings";
import { normalizeToolName, rulesFromStrings } from "@/policy/permissions";
import { buildSystemPrompt } from "@/core/agent/systemPrompt";
import { QueryEngine } from "@/core/agent/queryEngine";
import { runPlan, type AgentJob } from "@/core/plan/runner";
import { PLAN_SYSTEM_PROMPTS, planTools } from "@/core/plan/tools";
import { TraceCollector } from "@/core/training/traces";
import { bashTool } from "@/runtime/tools/core/bashTool";
import type { AgentEventSink, AgentRunSink, AgentTurnResult } from "@/core/agent/types";
import { detachedState, loadOrCreateRuntimeState } from "@/persistence/session";
import type { LocalStateRepository } from "@/persistence/storage";
import type { AppConfig } from "@/config/defaults";
import { asSessionId, type PermissionMode } from "@/shared/types";
import type { SkillSummary } from "@/runtime/tools";

/** Unter diesem Wert sind Treffer meist Zufall (ein einzelnes häufiges Wort). */
const SUGGEST_MIN_SCORE = 6;
/** Modellnamen aus Claude-Code-Agenten gibt es lokal nicht; dann gilt das Modell der Sitzung. */
const CLAUDE_MODELS = /^(sonnet|opus|haiku|fable|claude)/i;

export interface RuntimeConfigOverrides {
  providerId?: string;
  model?: string;
  baseUrl?: string;
  apiKeyEnvVar?: string;
  permissionMode?: PermissionMode;
  voice?: boolean;
  fresh?: boolean;
  /** Auftrag der Firma: liest und schreibt keinen Stand des Projekts und startet keine MCP-Server */
  detached?: boolean;
  /** nur für Tests: statt ~/.proletaria für eigene Plugins, Skills, Agenten und Befehle */
  home?: string;
}

export interface AppRuntime {
  /** Umgebungswerte, die erst die Einstellungen dieses Ordners gesetzt haben */
  addedEnv: string[];
  appStore: ReturnType<typeof createStore<ReturnType<typeof createAppState>>>;
  sessionStore: ReturnType<typeof createStore<ReturnType<typeof createSessionState>>>;
  runtimeContext: ReturnType<typeof createRuntimeContext>;
  providerRegistry: ReturnType<typeof createProviderRegistry>;
  toolRegistry: ToolRegistry;
  stateRepository: LocalStateRepository;
  resumed: boolean;
  settings: ProletariaSettings;
  hooks: HookEngine;
  services: ToolServices;
  systemPrompt: string;
  skills: SkillSummary[];
  agents: MarkdownDefinition[];
  commands: MarkdownDefinition[];
  plugins: LoadedPlugin[];
  mcpClients: McpClient[];
  maxTurns: number;
  contextTokens?: number;
  /** eine Ablage für alle Agenten: Ein Plan-Agent soll im Ziel-Repo keine Dateien hinterlassen */
  images: ImageStore;
  /** Ausgabe des Haupt-Agenten; Subagenten melden ihre Schritte ebenfalls dorthin */
  eventSink: { current?: AgentEventSink };
}

export function applyRuntimeConfigOverrides(
  config: AppConfig,
  settings: ProletariaSettings,
  overrides?: RuntimeConfigOverrides
): AppConfig {
  return {
    ...config,
    providerId: overrides?.providerId ?? settings.provider ?? config.providerId,
    model: overrides?.model ?? settings.model ?? config.model,
    reasoning: settings.reasoning ?? config.reasoning,
    permissionMode: overrides?.permissionMode ?? settings.permissions?.defaultMode ?? config.permissionMode,
    providerSettings: {
      ...config.providerSettings,
      openaiCompatible: {
        ...config.providerSettings.openaiCompatible,
        baseUrl: overrides?.baseUrl ?? settings.baseUrl ?? config.providerSettings.openaiCompatible.baseUrl,
        apiKeyEnvVar: overrides?.apiKeyEnvVar ?? config.providerSettings.openaiCompatible.apiKeyEnvVar
      }
    }
  };
}

/** Quellen in aufsteigender Priorität: Nutzer < Plugins < Projekt. */
function extensionSources(cwd: string, kind: "skills" | "agents" | "commands", plugins: LoadedPlugin[], includeClaude: boolean, own: string): SkillSource[] {
  const home = homedir();
  const pluginDir = (p: LoadedPlugin) => (kind === "skills" ? p.skillsDir : kind === "agents" ? p.agentsDir : p.commandsDir);
  return [
    ...(includeClaude ? [{ dir: join(home, ".claude", kind), source: "user:.claude" }] : []),
    { dir: join(own, kind), source: "user" },
    ...plugins.map((p) => ({ dir: pluginDir(p), source: `plugin:${p.name}`, prefix: kind === "skills" ? p.name : undefined })),
    ...(includeClaude ? [{ dir: join(cwd, ".claude", kind), source: "project:.claude" }] : []),
    { dir: join(cwd, ".proletaria", kind), source: "project" }
  ];
}

export async function createAppRuntime(
  cwd: string,
  overrides?: RuntimeConfigOverrides
): Promise<AppRuntime> {
  const settings = await loadSettings(cwd);
  const addedEnv = Object.keys(settings.env ?? {}).filter((key) => process.env[key] === undefined);
  for (const key of addedEnv) process.env[key] = settings.env![key];

  const { appState, sessionState, repository, resumed } = await (overrides?.detached ? detachedState(cwd) : loadOrCreateRuntimeState(cwd, overrides?.fresh));
  const resolvedConfig = applyRuntimeConfigOverrides(appState.config, settings, overrides);
  appState.config = resolvedConfig;
  appState.permissionContext = {
    ...appState.permissionContext,
    mode: resolvedConfig.permissionMode,
    alwaysAllowRules: [...appState.permissionContext.alwaysAllowRules, ...rulesFromStrings(settings.permissions?.allow, "allow", "userSettings")],
    alwaysDenyRules: [...appState.permissionContext.alwaysDenyRules, ...rulesFromStrings(settings.permissions?.deny, "deny", "userSettings")],
    alwaysAskRules: [...appState.permissionContext.alwaysAskRules, ...rulesFromStrings(settings.permissions?.ask, "ask", "userSettings")]
  };

  const includeClaude = settings.includeClaudeDirs !== false;
  const home = overrides?.home ?? join(homedir(), ".proletaria");
  const ownPlugins = await discoverPlugins(
    [join(home, "plugins"), join(cwd, ".proletaria", "plugins")],
    settings.enabledPlugins,
    // Selbst Hochgeladenes startet nur Programme, wenn das erlaubt wurde
    await programFilter(home)
  );
  const externalPlugins = await discoverExternalPlugins(
    (settings.pluginDirs ?? []).map((dir) => resolvePath(cwd, dir)),
    settings.enabledPlugins,
    settings.trustedPlugins
  );
  const plugins = [...externalPlugins.filter((p) => !ownPlugins.some((own) => own.name === p.name)), ...ownPlugins];

  // Hooks: Settings + Plugins + eingebauter Guard
  const hooks = new HookEngine();
  for (const [event, matchers] of Object.entries(settings.hooks ?? {})) hooks.add(event as never, matchers ?? []);
  for (const plugin of plugins) {
    for (const [event, matchers] of Object.entries(plugin.hooks)) hooks.add(event as never, matchers ?? []);
  }
  if (settings.guard?.enabled !== false) hooks.register("PreToolUse", destructiveActionGuard, "bash|write|edit|multi_edit");

  // Skills, Agents, Commands
  const skills = await discoverSkills([
    ...(settings.skillDirs ?? []).map((dir) => ({ dir: resolvePath(cwd, dir), source: "skillDirs" })),
    ...extensionSources(cwd, "skills", plugins, includeClaude, home)
  ]);
  const agents = await discoverMarkdownDefinitions(extensionSources(cwd, "agents", plugins, includeClaude, home));
  const commands = await discoverMarkdownDefinitions(extensionSources(cwd, "commands", plugins, includeClaude, home));

  // Nicht gelistete Skills: zur Eingabe passende vorschlagen, sonst erfährt das Modell nie von ihnen
  const { searchable } = splitSkills(skills, settings.pinnedSkills);
  if (searchable.length) {
    hooks.register("UserPromptSubmit", ({ prompt }) => {
      const hits = searchSkills(searchable, prompt ?? "", 4, SUGGEST_MIN_SCORE);
      if (hits.length === 0) return undefined;
      return { additionalContext: [`Vielleicht passende Skills (nur laden, wenn wirklich hilfreich):\n${hits.map((s) => `- ${s.name}: ${clip(s.description, 140)}`).join("\n")}`] };
    });
  }

  // MCP
  const mcpServers: Record<string, McpServerConfig> = { ...(settings.mcpServers ?? {}) };
  for (const plugin of plugins) Object.assign(mcpServers, plugin.mcpServers);
  const mcpClients = overrides?.detached ? [] : await connectMcpServers(mcpServers, cwd);
  const mcpTools = mcpClients.flatMap((c) => c.toToolDefinitions());

  const gitRoot = findGitRoot(cwd);
  const runtimeContext = { ...createRuntimeContext(cwd, gitRoot), isGitRepository: Boolean(gitRoot) };
  const appStore = createStore(appState);
  const sessionStore = createStore(sessionState);

  const providerRegistry = createProviderRegistry([
    new StubProviderAdapter(),
    new OpenAICompatibleAdapter({
      baseUrl: resolvedConfig.providerSettings.openaiCompatible.baseUrl,
      apiKey: process.env[resolvedConfig.providerSettings.openaiCompatible.apiKeyEnvVar]
    })
  ]);

  const allTools: ToolDefinition[] = [...createCoreTools(), ...mcpTools];
  const toolRegistry = createToolRegistry(allTools, { hooks });
  const maxTurns = settings.maxTurns ?? 100;

  const systemPrompt = buildSystemPrompt({
    cwd: runtimeContext.cwd,
    skills,
    pinnedSkills: settings.pinnedSkills,
    agents: [{ name: "general-purpose", description: "Allgemeiner Agent für Recherche und Umsetzung" }, ...agents],
    isGitRepository: runtimeContext.isGitRepository,
    append: settings.appendSystemPrompt,
    self: describeSelf(),
    voice: overrides?.voice
  });

  const services = createToolServices({
    skills: createSkillLookup(skills),
    webSearchUrl: settings.searxngUrl
  });

  // Nur Adressen aus Eingaben des Nutzers: Aufträge an Subagenten schreibt das Modell
  hooks.register("UserPromptSubmit", ({ session_id, prompt }) => {
    if (session_id === sessionStore.getState().id) for (const url of urlsFromText(prompt ?? "")) services.seenUrls.add(url);
    return undefined;
  });

  const eventSink: { current?: AgentEventSink } = {};
  const images = createImageStore(join(runtimeContext.cwd, ".proletaria", "images"));

  const labelled = (label: string): AgentEventSink => ({
    onNotice: (text) => eventSink.current?.onNotice?.(text),
    onToolStart: (name, input) => eventSink.current?.onToolStart?.(`${label}: ${name}`, input),
    onToolEnd: (name, toolResult) => eventSink.current?.onToolEnd?.(name, toolResult)
  });
  const reported = async (run: AgentRunSink | undefined, turn: () => Promise<AgentTurnResult>): Promise<AgentTurnResult> => {
    try {
      const result = await turn();
      run?.onEnd(result.stoppedBy === "aborted" ? "stopped" : result.stoppedBy === "length" || result.stoppedBy === "max_turns" ? "failed" : "done");
      return result;
    } catch (error) {
      run?.onEnd("failed", error instanceof Error ? error.message : String(error));
      throw error;
    }
  };

  // Subagenten: frischer Kontext, eigenes Tool-Set ohne task (keine Rekursion), gleiche Hooks und Rechte
  services.runSubagent = async ({ description, prompt, subagentType }) => {
    const definition = subagentType && subagentType !== "general-purpose"
      ? agents.find((a) => a.name === subagentType)
      : undefined;
    if (subagentType && subagentType !== "general-purpose" && !definition) {
      return `Unbekannter subagent_type ${subagentType}. Verfügbar: general-purpose, ${agents.map((a) => a.name).join(", ")}`;
    }
    const allowed = definition?.data.tools
      ? new Set(definition.data.tools.replace(/[\[\]"']/g, "").split(",").map((t) => normalizeToolName(t.trim())))
      : undefined;
    const subTools = allTools.filter((t) => t.name !== "task" && t.name !== "run_plan" && (!allowed || allowed.has(t.name) || [...allowed].some((a) => t.name.startsWith(`${a}__`))));
    const subSession = createStore(createSessionState(asSessionId(crypto.randomUUID()), runtimeContext.cwd, runtimeContext.projectRoot));
    const own = new AbortController();
    const subServices = createToolServices({
      skills: services.skills,
      webSearchUrl: services.webSearchUrl,
      askPermission: services.askPermission,
      askUser: services.askUser,
      shellCwd: services.shellCwd,
      seenUrls: services.seenUrls,
      // Gemeinsame Liste: sonst sieht niemand die Hintergrundbefehle eines Subagenten, und sie überleben das Programmende
      shells: services.shells,
      signal: services.signal ? AbortSignal.any([services.signal, own.signal]) : own.signal
    });
    const model = definition?.data.model && definition.data.model !== "inherit" && !CLAUDE_MODELS.test(definition.data.model) ? definition.data.model : undefined;
    const run = eventSink.current?.onAgentStart?.({
      title: description, agent: subagentType ?? "general-purpose", prompt, model: model ?? appStore.getState().config.model, stop: () => own.abort()
    });
    const engine = new QueryEngine({
      provider: providerRegistry.get(appStore.getState().config.providerId),
      toolRegistry: createToolRegistry(subTools, { hooks }),
      appStore,
      sessionStore: subSession,
      runtimeContext,
      services: subServices,
      images,
      hooks,
      systemPrompt: [systemPrompt, definition?.body ?? "Du bist ein Subagent. Erledige die Aufgabe vollständig und schließe mit einem knappen Bericht der Ergebnisse ab."].join("\n\n"),
      maxTurns,
      contextTokens: settings.contextTokens,
      visionModel: settings.visionModel,
      model,
      isSubagent: true,
      events: run ?? labelled("Subagent")
    });
    const result = await reported(run, () => engine.runTurn({ prompt }));
    if (own.signal.aborted) return `[Der Nutzer hat diesen Subagenten angehalten.]\n${result.assistantText}`.trim();
    return result.assistantText;
  };

  // Bestandene Aufgaben sind Trainingsdaten für ein eigenes Modell; sie bleiben auf diesem Rechner
  const traces = settings.collectTraces === false
    ? undefined
    : new TraceCollector(join(home, "training", "verlaeufe.jsonl"), (text) => eventSink.current?.onNotice?.(text));

  // Plan-Modus: jede Aufgabe und jede Prüfung bekommt einen Agenten mit leerem Kontext und nur den nötigen Werkzeugen
  const runPlanAgent = async (job: AgentJob, extra?: string): Promise<string> => {
    const agent = job.role === "pruefer" ? "Prüfer" : "Umsetzer";
    const label = `${job.taskId} ${agent}`;
    // Der Bereich Pläne liest die Schritte aus dem Hauptverlauf, deshalb gehen sie an beide
    const run = eventSink.current?.onAgentStart?.({ title: label, agent, prompt: job.prompt, model: appStore.getState().config.model, planned: true });
    const main = labelled(label);
    const tools = planTools(job);
    const planSession = createStore(createSessionState(asSessionId(crypto.randomUUID()), job.repo, job.repo));
    const engine = new QueryEngine({
      provider: providerRegistry.get(appStore.getState().config.providerId),
      toolRegistry: createToolRegistry(tools, { hooks }),
      appStore,
      sessionStore: planSession,
      runtimeContext: { ...runtimeContext, cwd: job.repo, projectRoot: job.repo },
      services: createToolServices({ askPermission: services.askPermission, signal: services.signal }),
      systemPrompt: PLAN_SYSTEM_PROMPTS[job.role],
      images,
      maxTurns: 60,
      contextTokens: settings.contextTokens,
      visionModel: settings.visionModel,
      isSubagent: true,
      reasoning: job.role === "pruefer" ? "on" : "off",
      events: {
        onText: (text) => run?.onText?.(text),
        onReasoning: (text) => run?.onReasoning?.(text),
        onToolProgress: (progress) => run?.onToolProgress?.(progress),
        onNotice: (text) => { main.onNotice?.(text); run?.onNotice?.(text); },
        onToolStart: (name, input) => { main.onToolStart?.(name, input); run?.onToolStart?.(name, input); },
        onToolEnd: (name, toolResult) => { main.onToolEnd?.(name, toolResult); run?.onToolEnd?.(name, toolResult); }
      }
    });
    const result = await reported(run, () => engine.runTurn({ prompt: extra ? `${extra}\n\n${job.prompt}` : job.prompt }));
    // Als Fehler melden: der Plan bleibt dann unterbrochen stehen, statt Halbfertiges zu prüfen
    if (result.stoppedBy === "aborted") throw new Error("Vom Nutzer angehalten.");
    // Der Plan kann in einem anderen Repo arbeiten als dem Startordner: Dessen Einstellung zählt auch
    if (job.role === "umsetzer" && (result.stoppedBy !== "end" || (await loadSettings(job.repo)).collectTraces === false)) traces?.drop(job.taskId);
    else if (job.role === "umsetzer") {
      const { messages, context } = planSession.getState();
      traces?.hold({ taskId: job.taskId, repo: job.repo, model: appStore.getState().config.model, system: PLAN_SYSTEM_PROMPTS.umsetzer, tools, messages, compacted: Boolean(context.lastCompactedAt) });
    }
    return result.assistantText;
  };
  services.runCheck = async (command, cwd) => {
    const result = await bashTool.execute({ command: `${command} 2>&1`, timeout: 600_000 }, { cwd, sessionId: "plan", permissionContext: appStore.getState().permissionContext, services: createToolServices({ signal: services.signal }) });
    return { ok: result.status === "completed", output: result.content };
  };
  services.runPlan = ({ planPath, range, cwd: repo = runtimeContext.cwd, extra }) => runPlan({ planPath, cwd: repo, range }, {
    runAgent: (job) => runPlanAgent(job, extra?.[job.role]),
    log: (text) => eventSink.current?.onNotice?.(text),
    onEvent(event) {
      if (event.type === "done") traces?.passed(event.task, event.commit);
      if (event.type === "start" || event.type === "end") traces?.clear();
      if (!("file" in event)) { eventSink.current?.onPlan?.(event); return; }
      // „plan.md“ und „PLAN.md“ sind unter Windows dieselbe Datei und sollen auch so erscheinen
      const real = (path: string) => { try { return realpathSync.native(path); } catch { return path; } };
      const file = relative(real(runtimeContext.cwd), real(event.file));
      eventSink.current?.onPlan?.({ ...event, file: file.startsWith("..") || isAbsolute(file) ? event.file : file.replaceAll("\\", "/") });
    },
    aborted: () => services.signal?.aborted ?? false,
    runCommand: services.runCheck!
  });

  return {
    addedEnv,
    appStore,
    sessionStore,
    runtimeContext,
    providerRegistry,
    toolRegistry,
    stateRepository: repository,
    resumed,
    settings,
    hooks,
    services,
    systemPrompt,
    skills,
    agents,
    commands,
    plugins,
    mcpClients,
    maxTurns,
    contextTokens: settings.contextTokens,
    images,
    eventSink
  };
}

export function createEngineForRuntime(runtime: AppRuntime, events?: AgentEventSink): QueryEngine {
  runtime.eventSink.current = events;
  if (events) runtime.hooks.onError = (text) => runtime.eventSink.current?.onNotice?.(text);
  return new QueryEngine({
    provider: runtime.providerRegistry.get(runtime.appStore.getState().config.providerId),
    toolRegistry: runtime.toolRegistry,
    appStore: runtime.appStore,
    sessionStore: runtime.sessionStore,
    runtimeContext: runtime.runtimeContext,
    services: runtime.services,
    images: runtime.images,
    hooks: runtime.hooks,
    systemPrompt: runtime.systemPrompt,
    maxTurns: runtime.maxTurns,
    contextTokens: runtime.contextTokens,
    visionModel: runtime.settings.visionModel,
    events
  });
}

export async function shutdownRuntime(runtime: AppRuntime): Promise<void> {
  await runtime.hooks.run("SessionEnd", { session_id: runtime.sessionStore.getState().id, cwd: runtime.runtimeContext.cwd });
  for (const shell of runtime.services.shells.values()) if (shell.exitCode === null) killTree(shell.child);
  for (const client of runtime.mcpClients) client.close();
}
