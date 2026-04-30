import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import type { QueryEngine } from "@/core/agent";
import type { AppRuntime } from "@/core/app/runtime";
import { checkpointRuntime } from "@/persistence/session";

function printBanner(runtime: AppRuntime): void {
  const lines = [
    "ProletariaLLM REPL online.",
    `Session: ${runtime.sessionStore.getState().id}`,
    `Resume: ${runtime.resumed ? "restored" : "fresh"}`,
    `Tools: ${runtime.toolRegistry.list().map((tool) => tool.name).join(", ")}`,
    'Commands: /help, /status, /exit'
  ];

  for (const line of lines) {
    console.log(line);
  }
}

async function runPrompt(
  engine: QueryEngine,
  runtime: AppRuntime,
  prompt: string
): Promise<void> {
  const result = await engine.runTurn({ prompt });
  await checkpointRuntime(runtime);
  console.log(`\n${result.assistantText}\n`);
}

export async function startRepl(engine: QueryEngine, runtime: AppRuntime): Promise<void> {
  printBanner(runtime);

  const readline = createInterface({ input, output });

  try {
    while (true) {
      const raw = await readline.question("proletaria> ");
      const prompt = raw.trim();

      if (!prompt) {
        continue;
      }

      if (prompt === "/exit") {
        console.log("Session closed.");
        break;
      }

      if (prompt === "/help") {
        console.log("Commands: /help, /status, /exit");
        continue;
      }

      if (prompt === "/status") {
        const session = runtime.sessionStore.getState();
        console.log(`Session: ${session.id}`);
        console.log(`Messages: ${session.messages.length}`);
        console.log(`Last update: ${session.context.lastUpdatedAt}`);
        continue;
      }

      await runPrompt(engine, runtime, prompt);
    }
  } finally {
    readline.close();
  }
}
