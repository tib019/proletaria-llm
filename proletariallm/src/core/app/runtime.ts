import { createAppState } from "@/state/app";
import { createSessionState } from "@/state/session";
import { createStore } from "@/state/store";
import { createRuntimeContext } from "@/core/context";
import { OpenAICompatibleAdapter, StubProviderAdapter } from "@/provider/adapters";
import { createProviderRegistry } from "@/provider/registry";
import { createToolRegistry, readFileTool, searchFilesTool, shellTool } from "@/runtime/tools";
import { loadOrCreateRuntimeState } from "@/persistence/session";
import type { LocalStateRepository } from "@/persistence/storage";
import type { AppConfig } from "@/config/defaults";

export interface RuntimeConfigOverrides {
  providerId?: string;
  model?: string;
  baseUrl?: string;
  apiKeyEnvVar?: string;
}

export interface AppRuntime {
  appStore: ReturnType<typeof createStore<ReturnType<typeof createAppState>>>;
  sessionStore: ReturnType<typeof createStore<ReturnType<typeof createSessionState>>>;
  runtimeContext: ReturnType<typeof createRuntimeContext>;
  providerRegistry: ReturnType<typeof createProviderRegistry>;
  toolRegistry: ReturnType<typeof createToolRegistry>;
  stateRepository: LocalStateRepository;
  resumed: boolean;
}

function applyRuntimeConfigOverrides(
  config: AppConfig,
  overrides?: RuntimeConfigOverrides
): AppConfig {
  if (!overrides) {
    return config;
  }

  return {
    ...config,
    providerId: overrides.providerId ?? config.providerId,
    model: overrides.model ?? config.model,
    providerSettings: {
      ...config.providerSettings,
      openaiCompatible: {
        ...config.providerSettings.openaiCompatible,
        baseUrl: overrides.baseUrl ?? config.providerSettings.openaiCompatible.baseUrl,
        apiKeyEnvVar:
          overrides.apiKeyEnvVar ?? config.providerSettings.openaiCompatible.apiKeyEnvVar
      }
    }
  };
}

export async function createAppRuntime(
  cwd: string,
  overrides?: RuntimeConfigOverrides
): Promise<AppRuntime> {
  const { appState, sessionState, repository, resumed } = await loadOrCreateRuntimeState(cwd);
  const resolvedConfig = applyRuntimeConfigOverrides(appState.config, overrides);
  const openAICompatibleApiKey =
    process.env[resolvedConfig.providerSettings.openaiCompatible.apiKeyEnvVar];
  appState.config = resolvedConfig;

  return {
    appStore: createStore(appState),
    sessionStore: createStore(sessionState),
    runtimeContext: createRuntimeContext(cwd),
    providerRegistry: createProviderRegistry([
      new StubProviderAdapter(),
      new OpenAICompatibleAdapter({
        baseUrl: resolvedConfig.providerSettings.openaiCompatible.baseUrl,
        apiKey: openAICompatibleApiKey
      })
    ]),
    toolRegistry: createToolRegistry([shellTool, readFileTool, searchFilesTool]),
    stateRepository: repository,
    resumed
  };
}
