export interface AppConfig {
  providerId: string;
  model: string;
  /** Denken des Modells; ohne Angabe entscheidet der Server */
  reasoning?: "on" | "off";
  permissionMode: "default" | "plan" | "acceptEdits" | "dontAsk" | "bypassPermissions";
  verbose: boolean;
  providerSettings: {
    openaiCompatible: {
      baseUrl: string;
      apiKeyEnvVar: string;
    };
  };
  permissionPresets: {
    alwaysAllowTools: string[];
    alwaysDenyTools: string[];
    alwaysAskTools: string[];
  };
}

export function createDefaultConfig(): AppConfig {
  return {
    providerId: process.env.PROLETARIA_PROVIDER ?? "stub-local",
    model: process.env.PROLETARIA_MODEL ?? "proletaria-stub",
    permissionMode: "default",
    verbose: false,
    providerSettings: {
      openaiCompatible: {
        baseUrl: process.env.PROLETARIA_BASE_URL ?? "http://localhost:11434/v1",
        apiKeyEnvVar: process.env.PROLETARIA_API_KEY_ENV ?? "PROLETARIA_API_KEY"
      }
    },
    permissionPresets: {
      alwaysAllowTools: [],
      alwaysDenyTools: [],
      alwaysAskTools: []
    }
  };
}
