import { expect, test } from "bun:test";
import { join } from "node:path";
import { QueryEngine } from "@/core/agent";
import { createImageStore, normalizeImage } from "@/core/images";
import type { ProviderRequest, ProviderStreamEvent } from "@/provider/core/contracts";
import { createToolRegistry, createToolServices, readTool } from "@/runtime/tools";
import { asSessionId } from "@/shared/types";
import { createAppState } from "@/state/app";
import { createSessionState } from "@/state/session";
import { createStore } from "@/state/store";
import { ctx, tempDir } from "./helpers";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64");
const read = (id: string, file_path: string): ProviderStreamEvent => ({ type: "tool_call", toolName: "read", toolCallId: id, input: { file_path } });
const done: ProviderStreamEvent[] = [{ type: "text_delta", text: "fertig" }, { type: "completed" }];

async function setup(script: ProviderStreamEvent[][]) {
  const cwd = await tempDir();
  await Bun.write(join(cwd, "a.png"), PNG);
  await Bun.write(join(cwd, "b.png"), PNG);
  await Bun.write(join(cwd, "falsch.png"), "kein bild");
  const requests: ProviderRequest[] = [];
  const app = createAppState();
  app.permissionContext.mode = "bypassPermissions";
  const sessionStore = createStore(createSessionState(asSessionId("s1"), cwd));
  const images = createImageStore(join(cwd, "bilder"));
  const engine = new QueryEngine({
    provider: { id: "test", capabilities: { supported: [] }, async *stream(request: ProviderRequest) { requests.push(request); yield* script[Math.min(requests.length, script.length) - 1]; } },
    toolRegistry: createToolRegistry([readTool]), appStore: createStore(app), sessionStore,
    runtimeContext: { cwd, isGitRepository: false }, services: createToolServices(), systemPrompt: "SYS", images, retryDelayMs: 1
  });
  return { cwd, engine, requests, sessionStore, images };
}

test("Bilder folgen gesammelt nach allen Werkzeugergebnissen", async () => {
  const { engine, requests, sessionStore } = await setup([[read("1", "a.png"), read("2", "b.png")], done]);
  await engine.runTurn({ prompt: "sieh dir beide an" });
  const messages = requests[1].messages;
  expect(messages.map((m) => m.role)).toEqual(["user", "assistant", "tool", "tool", "user"]);
  expect(messages[4].parts.filter((p) => p.type === "image" && p.data)).toHaveLength(2);
  expect(messages[4].metadata?.source).toBe("tool");
  expect(JSON.stringify(sessionStore.getState())).not.toContain("base64");
});
test("angehängte Bilder stehen in der Nachricht des Nutzers", async () => {
  const { engine, requests, images } = await setup([done]);
  const image = await images.save(await normalizeImage(PNG), "schirm.png");
  await engine.runTurn({ prompt: "", images: [image] });
  expect(requests[0].messages[0].parts).toContainEqual(expect.objectContaining({ type: "image", name: "schirm.png", data: expect.any(String) }));
});
test("lehnt der Server das Bild ab, geht die nächste Nachricht ohne es durch", async () => {
  const { engine, requests, images } = await setup([[{ type: "error", message: "invalid image input" }], done]);
  const image = await images.save(await normalizeImage(PNG), "schirm.png");
  await expect(engine.runTurn({ prompt: "sieh", images: [image] })).rejects.toThrow("Der Modellserver hat die Anfrage mit Bild abgelehnt: invalid image input");
  await engine.runTurn({ prompt: "weiter" });
  expect(requests[1].messages.flatMap((m) => m.parts).some((p) => p.type === "image")).toBe(false);
  expect(JSON.stringify(requests[1].messages)).toContain("vom Modellserver abgelehnt");
});
test("read: Bild mit Maßen, Schein-Bild als Fehler", async () => {
  const { cwd } = await setup([done]);
  const good = await readTool.execute({ file_path: "a.png" }, ctx(cwd));
  expect(good).toMatchObject({ status: "completed", content: "Bild a.png (1×1), folgt in der nächsten Nachricht." });
  expect(good.images).toHaveLength(1);
  const bad = await readTool.execute({ file_path: "falsch.png" }, ctx(cwd));
  expect(bad).toMatchObject({ status: "failed", content: "Das ist kein lesbares Bild." });
});
test("ist nur der Server weg, bleibt das Bild für den nächsten Versuch erhalten", async () => {
  const lost: ProviderStreamEvent[] = [{ type: "error", message: "ECONNREFUSED" }];
  const { engine, requests, images } = await setup([lost, lost, lost, done]);
  const image = await images.save(await normalizeImage(PNG), "schirm.png");
  await expect(engine.runTurn({ prompt: "sieh", images: [image] })).rejects.toThrow(/^ECONNREFUSED$/);
  await engine.runTurn({ prompt: "weiter" });
  expect(requests[3].messages[0].parts.some((p) => p.type === "image" && p.data)).toBe(true);
});
