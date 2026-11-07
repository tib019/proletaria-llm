export interface CliArgs {
  prompt?: string;
  help: boolean;
  once: boolean;
  probeProvider: boolean;
  providerId?: string;
  model?: string;
  baseUrl?: string;
  apiKeyEnvVar?: string;
}

export function parseCliArgs(argv: string[]): CliArgs {
  let prompt: string | undefined;
  let help = false;
  let once = false;
  let probeProvider = false;
  let providerId: string | undefined;
  let model: string | undefined;
  let baseUrl: string | undefined;
  let apiKeyEnvVar: string | undefined;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (arg === "--help" || arg === "-h") {
      help = true;
      continue;
    }

    if (arg === "--once") {
      once = true;
      continue;
    }

    if (arg === "--probe-provider") {
      probeProvider = true;
      once = true;
      continue;
    }

    if (arg === "--prompt" || arg === "-p") {
      prompt = argv[index + 1];
      index += 1;
      continue;
    }

    if (arg === "--provider") {
      providerId = argv[index + 1];
      index += 1;
      continue;
    }

    if (arg === "--model") {
      model = argv[index + 1];
      index += 1;
      continue;
    }

    if (arg === "--base-url") {
      baseUrl = argv[index + 1];
      index += 1;
      continue;
    }

    if (arg === "--api-key-env") {
      apiKeyEnvVar = argv[index + 1];
      index += 1;
      continue;
    }

    if (!arg.startsWith("-")) {
      prompt = prompt ? `${prompt} ${arg}` : arg;
    }
  }

  if (prompt) {
    once = true;
  }

  return {
    prompt,
    help,
    once,
    probeProvider,
    providerId,
    model,
    baseUrl,
    apiKeyEnvVar
  };
}

export function formatHelpText(): string {
  return [
    "ProletariaLLM CLI",
    "",
    "Usage:",
    "  proletariallm --prompt \"Summarize the repo state\"",
    "  proletariallm --once --prompt \"Search for provider adapters\"",
    "  proletariallm --provider openai-compatible --model hf.co/unsloth/Qwen3.8-27B-GGUF:UD-Q3_K_XL --base-url http://localhost:11434/v1 --probe-provider",
    "  proletariallm",
    "",
    "REPL commands:",
    "  /help   Show command help",
    "  /status Show current session state",
    "  /exit   End the current REPL session"
  ].join("\n");
}
