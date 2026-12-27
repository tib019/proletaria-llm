import { spawn } from "node:child_process";
import { resolvePrompt, runPlanCommand } from "@/core/app/commands";
import { createEngineForRuntime, type AppRuntime } from "@/core/app/runtime";
import { normalizeImage } from "@/core/images";
import { inspectPlan, listPlans } from "@/core/plan/overview";
import { checkpointRuntime } from "@/persistence/session";
import { clip } from "@/runtime/skills";
import { resolvePath, runProcess } from "@/runtime/tools/core/util";
import { asSessionId } from "@/shared/types";
import { createSessionState, type SessionState } from "@/state/session";
import { AntiKi } from "./anti-ki";
import { createDesignDesk } from "./design";
import { itemsFromMessages, listSessions } from "./history";
import { PLAN_MODE_REFUSAL, UiHub } from "./hub";
import { startUiServer } from "./server";

const FIRST_PORT = 4747;
const MAX_PORTS = 20;
const DEFAULT_CONTEXT_TOKENS = 8192;

export function startOnFreePort<T>(start: (port: number) => T): T {
  for (let port = FIRST_PORT; ; port += 1) {
    try { return start(port); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE" || port >= FIRST_PORT + MAX_PORTS - 1) throw error; }
  }
}

const ANTI_KI = "anti-ki";
const DATABASE_TIMEOUT_MS = 90_000;

/** Neo4j startet in Docker von selbst mit. Der Befehl ist fest, aus dem Fenster kommt nur der Klick. */
async function startDatabase(): Promise<void> {
  const result = await runProcess("docker", ["desktop", "start"], { timeoutMs: DATABASE_TIMEOUT_MS });
  if (result.code === 127) throw new Error("Docker Desktop ist nicht installiert oder nicht im Pfad.");
  if (result.timedOut) throw new Error("Docker Desktop ist nicht rechtzeitig gestartet.");
  if (result.code !== 0) throw new Error(`Docker Desktop startet nicht: ${clip(result.stderr || result.stdout, 300)}`);
}

export function createUiHub(runtime: AppRuntime): UiHub {
  const { services, appStore, sessionStore, runtimeContext } = runtime;
  const use = async (session: SessionState) => {
    sessionStore.setState(session);
    services.readFiles.clear();
    services.todos = [];
    services.promptTokens = undefined;
    appStore.updateState((s) => ({ ...s, currentSessionId: session.id }));
    await checkpointRuntime(runtime);
  };

  const antiKi = runtime.mcpClients.find((c) => c.name === ANTI_KI);
  const hub: UiHub = new UiHub({
    antiKi: new AntiKi(antiKi && (() => antiKi.clone())),
    startDatabase,
    design: createDesignDesk(runtime),
    services,
    async saveImages(uploads) {
      // Erst alle prüfen, dann speichern: Ein defektes Bild soll keine Reste hinterlassen
      const checked = await Promise.all(uploads.map(async ({ name, data }) => ({ name, image: await normalizeImage(Buffer.from(data, "base64")) })));
      return Promise.all(checked.map(({ name, image }) => runtime.images.save(image, name)));
    },
    image: (id) => runtime.images.load(id),
    async runTurn(text, images) {
      try {
        const engine = createEngineForRuntime(runtime, hub.events);
        const plan = /^\/plan(?:\s+(.*))?$/s.exec(text);
        if (plan) {
          if (appStore.getState().permissionContext.mode === "plan") throw new Error(PLAN_MODE_REFUSAL);
          await runPlanCommand(runtime, plan[1] ?? "");
        } else await engine.runTurn({ prompt: await resolvePrompt(runtime, text), images });
      } finally { await checkpointRuntime(runtime); }
    },
    plans: () => listPlans(runtimeContext.cwd),
    plan: (file) => inspectPlan(runtimeContext.cwd, file),
    async runPlan(file, range) {
      createEngineForRuntime(runtime, hub.events);
      try { await services.runPlan!({ planPath: resolvePath(runtimeContext.cwd, file), range }); }
      finally { await checkpointRuntime(runtime); }
    },
    items: () => itemsFromMessages(sessionStore.getState().messages),
    status() {
      const { config, permissionContext } = appStore.getState();
      const used = services.promptTokens;
      return {
        cwd: runtimeContext.cwd, sessionId: sessionStore.getState().id, model: config.model, mode: permissionContext.mode, reasoning: config.reasoning ?? null,
        contextPercent: used ? Math.min(100, Math.round((used / (runtime.contextTokens ?? DEFAULT_CONTEXT_TOKENS)) * 100)) : null
      };
    },
    newSession: () => use(createSessionState(asSessionId(crypto.randomUUID()), runtimeContext.cwd, runtimeContext.projectRoot)),
    async openSession(id) {
      // Nur bekannte Sitzungen: Die Kennung kommt aus dem Browser und wird Teil eines Dateinamens
      const known = (await listSessions(runtimeContext.cwd)).some((s) => s.id === id);
      const session = known ? await runtime.stateRepository.loadSessionState(id) : null;
      if (!session) throw new Error("Sitzung nicht gefunden.");
      await use(session);
    },
    setMode: (mode) => appStore.updateState((s) => ({ ...s, config: { ...s.config, permissionMode: mode }, permissionContext: { ...s.permissionContext, mode } })),
    setReasoning: (reasoning) => appStore.updateState((s) => ({ ...s, config: { ...s.config, reasoning } })),
    sessions: () => listSessions(runtimeContext.cwd),
    async info() {
      const { providerId, model } = appStore.getState().config;
      const vision = await runtime.providerRegistry.get(providerId).vision?.(runtime.settings.visionModel ?? model);
      const entry = (e: { name: string; description: string }) => ({ name: e.name, detail: clip(e.description, 160) });
      return {
        skills: runtime.skills.map(entry),
        commands: [{ name: "plan", detail: "Plan-Datei abarbeiten: /plan <datei> [T04-T06]" }, ...runtime.commands.filter((c) => c.name !== "plan").map(entry)],
        agents: [{ name: "general-purpose", detail: "Allgemeiner Agent für Recherche und Umsetzung" }, ...runtime.agents.map(entry)],
        tools: runtime.toolRegistry.list().map(entry),
        plugins: runtime.plugins.map((p) => ({ name: p.name, detail: [p.version, p.description && clip(p.description, 140)].filter(Boolean).join(" · ") })),
        mcp: runtime.mcpClients.map((c) => (c.error ? { name: c.name, detail: c.error, error: true } : { name: c.name, detail: c.tools.map((t) => t.name).join(", ") })),
        hooks: runtime.hooks.count(),
        guard: runtime.settings.guard?.enabled !== false,
        ...(vision === undefined ? {} : { vision })
      };
    }
  });
  return hub;
}

/** BROWSER=none unterdrückt das Öffnen. */
function openBrowser(url: string): void {
  if (process.env.BROWSER === "none") return;
  const [command, args] = process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] as const : [process.platform === "darwin" ? "open" : "xdg-open", [url]] as const;
  spawn(command, [...args], { stdio: "ignore", detached: true, windowsHide: true }).on("error", () => undefined).unref();
}

/** Läuft, bis das Programm mit Strg+C beendet wird. */
export async function runUi(runtime: AppRuntime): Promise<void> {
  const hub = createUiHub(runtime);
  const ui = startOnFreePort((port) => startUiServer(hub, { port }));
  console.log(`\nOberfläche: ${ui.url}\nNur auf diesem Rechner erreichbar. Beenden mit Strg+C.`);
  openBrowser(ui.url);
  await new Promise<void>((done) => { for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.once(signal, () => done()); });
  await hub.handle({ type: "stop" });
  ui.stop();
}
