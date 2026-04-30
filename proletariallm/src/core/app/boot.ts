import { formatHelpText, type CliArgs, startRepl } from "@/client/cli";
import { QueryEngine } from "@/core/agent";
import { checkpointRuntime } from "@/persistence/session";
import { createAppRuntime } from "./runtime";

function printRuntimeSummary(runtime: Awaited<ReturnType<typeof createAppRuntime>>): void {
  const provider = runtime.providerRegistry.get(runtime.appStore.getState().config.providerId);
  const messageCount = runtime.sessionStore.getState().messages.length;

  const lines = [
    "ProletariaLLM boot sequence initialized.",
    `Resume mode: ${runtime.resumed ? "restored existing state" : "created fresh state"}`,
    `Session initialized: ${runtime.sessionStore.getState().id}`,
    `Working directory: ${runtime.runtimeContext.cwd}`,
    `Provider online: ${provider.id}`,
    `Tools online: ${runtime.toolRegistry.list().map((tool) => tool.name).join(", ")}`,
    `Messages recorded: ${messageCount}`,
    `State root: ${runtime.stateRepository.rootDir}`
  ];

  for (const line of lines) {
    console.log(line);
  }
}

export async function bootApp(args: CliArgs): Promise<void> {
  const runtime = await createAppRuntime(process.cwd(), {
    providerId: args.providerId,
    model: args.model,
    baseUrl: args.baseUrl,
    apiKeyEnvVar: args.apiKeyEnvVar
  });
  const provider = runtime.providerRegistry.get(runtime.appStore.getState().config.providerId);
  const engine = new QueryEngine({
    provider,
    toolRegistry: runtime.toolRegistry,
    appStore: runtime.appStore,
    sessionStore: runtime.sessionStore,
    runtimeContext: runtime.runtimeContext
  });

  if (args.help) {
    console.log(formatHelpText());
    return;
  }

  if (args.probeProvider) {
    printRuntimeSummary(runtime);
    const probe = provider.probe ? await provider.probe() : {
      ok: false,
      message: "Selected provider does not implement probe()."
    };
    await checkpointRuntime(runtime);
    console.log(`Provider probe: ${probe.ok ? "ok" : "failed"}`);
    console.log(`Message: ${probe.message}`);
    if (probe.details) {
      console.log(`Details: ${JSON.stringify(probe.details)}`);
    }
    return;
  }

  if (args.once && args.prompt) {
    printRuntimeSummary(runtime);
    const turn = await engine.runTurn({
      prompt: args.prompt
    });
    await checkpointRuntime(runtime);
    console.log(`Assistant response: ${turn.assistantText}`);
    return;
  }

  printRuntimeSummary(runtime);
  await checkpointRuntime(runtime);
  await startRepl(engine, runtime);
}
