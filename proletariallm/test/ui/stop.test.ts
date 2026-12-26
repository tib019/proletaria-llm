import { expect, test } from "bun:test";
import { QueryEngine } from "@/core/agent";
import type { ProviderAdapter, ProviderRequest, ProviderStreamEvent } from "@/provider/core/contracts";
import { bashTool, createToolRegistry, createToolServices } from "@/runtime/tools";
import { createAppState } from "@/state/app";
import { createSessionState } from "@/state/session";
import { createStore } from "@/state/store";
import { asSessionId } from "@/shared/types";
import { tempDir } from "../helpers";

async function setup(stream: (request: ProviderRequest) => AsyncIterable<ProviderStreamEvent>) {
  const cwd = await tempDir();
  const app = createAppState();
  app.permissionContext.mode = "bypassPermissions";
  app.config.permissionMode = "bypassPermissions";
  const controller = new AbortController();
  const sessionStore = createStore(createSessionState(asSessionId("s1"), cwd));
  const provider: ProviderAdapter = { id: "test", capabilities: { supported: [] }, stream };
  const engine = new QueryEngine({
    provider, sessionStore, toolRegistry: createToolRegistry([bashTool]), appStore: createStore(app),
    runtimeContext: { cwd, isGitRepository: false }, services: createToolServices({ signal: controller.signal })
  });
  return { engine, controller, parts: () => sessionStore.getState().messages.flatMap((m) => m.parts) };
}

test("Stopp während der Antwort: der bisherige Text bleibt, kein Fehler", async () => {
  const { engine, controller, parts } = await setup(async function* (request) {
    yield { type: "text_delta", text: "halb fertig" };
    await new Promise((done) => request.signal!.addEventListener("abort", done));
    yield { type: "error", message: "aborted" };
  });
  setTimeout(() => controller.abort(), 50);
  expect((await engine.runTurn({ prompt: "los" })).stoppedBy).toBe("aborted");
  expect(parts().some((p) => p.type === "text" && p.text.includes("halb fertig"))).toBe(true);
});

test("Stopp während eines Befehls: er endet, und jeder Aufruf hat ein Ergebnis", async () => {
  const { engine, controller, parts } = await setup(async function* () {
    yield { type: "tool_call", toolName: "bash", toolCallId: "1", input: { command: "sleep 20" } };
    yield { type: "tool_call", toolName: "bash", toolCallId: "2", input: { command: "echo zwei" } };
    yield { type: "completed" };
  });
  const started = Date.now();
  setTimeout(() => controller.abort(), 1000);
  expect((await engine.runTurn({ prompt: "los" })).stoppedBy).toBe("aborted");
  expect(Date.now() - started).toBeLessThan(10_000);
  const results = parts().filter((p) => p.type === "tool_result");
  expect(results).toHaveLength(2);
  expect(results.every((p) => p.type === "tool_result" && !p.output.includes("zwei"))).toBe(true);
}, 30_000);
test("Stopp gibt die Sitzung auch frei, wenn ein zurückgelassener Prozess die Ausgabe offen hält", async () => {
  const command = process.platform === "win32" ? "Start-Process ping -ArgumentList '-n','15','127.0.0.1' -NoNewWindow; echo fertig" : "setsid sleep 15 & echo fertig";
  const { engine, controller } = await setup(async function* () {
    yield { type: "tool_call", toolName: "bash", toolCallId: "1", input: { command } };
    yield { type: "completed" };
  });
  setTimeout(() => controller.abort(), 3000);
  const started = Date.now();
  expect((await engine.runTurn({ prompt: "los" })).stoppedBy).toBe("aborted");
  expect(Date.now() - started).toBeLessThan(8000);
}, 30_000);
