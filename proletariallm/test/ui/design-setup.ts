import { expect } from "bun:test";
import { createUiHub } from "@/client/web";
import type { UiEvent } from "@/client/web/state";
import { createAppRuntime, shutdownRuntime, type AppRuntime } from "@/core/app/runtime";
import type { ProviderAdapter, ProviderRequest, ProviderStreamEvent } from "@/provider/core/contracts";
import { tempDir } from "../helpers";

export const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==";
export let runtime: AppRuntime | undefined;
/** In jeder Testdatei selbst anmelden: Dieses Modul lädt nur einmal */
export const cleanUp = async () => { if (runtime) await shutdownRuntime(runtime); runtime = undefined; };

export const page = (body: string) => `<!doctype html><html lang="de"><head><title>T</title></head><body>${body}</body></html>`;
export const write = (html: string): ProviderStreamEvent => ({ type: "tool_call", toolName: "design_write", toolCallId: crypto.randomUUID(), input: { html, replace_all_content: true } });
export const say: ProviderStreamEvent[] = [{ type: "text_delta", text: "Fertig." }, { type: "completed" }];
export type Reply = ProviderStreamEvent[] | ((request: ProviderRequest) => Promise<ProviderStreamEvent[]>);

export async function setup(script: Reply[]) {
  const cwd = await tempDir();
  runtime = await createAppRuntime(cwd, { providerId: "stub-local", fresh: true });
  const requests: ProviderRequest[] = [];
  const provider: ProviderAdapter = { id: "test", capabilities: { supported: [] }, async *stream(request: ProviderRequest) {
    requests.push(request);
    const reply = script[Math.min(requests.length, script.length) - 1];
    yield* typeof reply === "function" ? await reply(request) : reply;
  } };
  runtime.providerRegistry.get = () => provider;
  const hub = createUiHub(runtime);
  const events: UiEvent[] = [];
  hub.subscribe((e) => events.push(e));
  return { cwd, hub, requests, events };
}
export type Hub = ReturnType<typeof createUiHub>;
export const idle = async (hub: Hub) => { for (let i = 0; i < 2000 && hub.busy; i += 1) await Bun.sleep(5); expect(hub.busy).toBe(false); };
export const create = { type: "design_create" as const, title: "Lesekreis", kind: "webseite" as const, purpose: "Neue Leute einladen", audience: "Nachbarn", tone: "" };
export const html = async (hub: Hub) => (await hub.design.preview("lesekreis", "bearbeiten")).html;
