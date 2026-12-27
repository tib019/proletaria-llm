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

async function setup(script: ProviderStreamEvent[][], contextTokens?: number, visionModel?: string) {
  const cwd = await tempDir();
  await Bun.write(join(cwd, "a.png"), PNG);
  await Bun.write(join(cwd, "b.png"), PNG);
  await Bun.write(join(cwd, "falsch.png"), "kein bild");
  const requests: ProviderRequest[] = [];
  const app = createAppState();
  app.permissionContext.mode = "bypassPermissions";
  const sessionStore = createStore(createSessionState(asSessionId("s1"), cwd));
  const images = createImageStore(join(cwd, "bilder"));
  const notices: string[] = [];
  const engine = new QueryEngine({
    provider: { id: "test", capabilities: { supported: [] }, async *stream(request: ProviderRequest) { requests.push(request); yield* script[Math.min(requests.length, script.length) - 1]; } },
    toolRegistry: createToolRegistry([readTool]), appStore: createStore(app), sessionStore,
    runtimeContext: { cwd, isGitRepository: false }, services: createToolServices(), systemPrompt: "SYS", images, retryDelayMs: 1, contextTokens, visionModel,
    events: { onNotice: (text) => { notices.push(text); } }
  });
  return { cwd, engine, requests, sessionStore, images, notices };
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
const hasImage = (request: ProviderRequest) => request.messages.some((m) => m.parts.some((p) => p.type === "image"));

test("lehnt der Server das Bild ab, geht es ohne weiter, mit Hinweis und auch danach", async () => {
  const { engine, requests, images, notices } = await setup([[{ type: "error", message: "invalid image input" }], done]);
  const image = await images.save(await normalizeImage(PNG), "schirm.png");
  await engine.runTurn({ prompt: "sieh", images: [image] });
  await engine.runTurn({ prompt: "weiter" });
  expect(requests.map(hasImage)).toEqual([true, false, false]);
  expect(JSON.stringify(requests[2].messages)).toContain("vom Modellserver abgelehnt");
  expect(notices).toEqual(["[Der Modellserver nimmt das Bild nicht an, weiter ohne: invalid image input]"]);
});
test("kann das Modell keine Bilder, bricht read auf ein Bild den Auftrag nicht ab", async () => {
  const { engine, requests } = await setup([[read("1", "a.png")], [{ type: "error", message: "does not support images" }], done]);
  expect((await engine.runTurn({ prompt: "räum auf" })).assistantText).toBe("fertig");
  expect(requests.map(hasImage)).toEqual([false, true, false]);
});
test("liegt der Fehler nicht am Bild, bleibt es erhalten und der echte Fehler steht da", async () => {
  const broken: ProviderStreamEvent[] = [{ type: "error", message: "model requires more system memory" }];
  const { engine, requests, images, notices } = await setup([broken, broken, done]);
  const image = await images.save(await normalizeImage(PNG), "schirm.png");
  await expect(engine.runTurn({ prompt: "sieh", images: [image] })).rejects.toThrow(/^model requires more system memory$/);
  await engine.runTurn({ prompt: "nochmal" });
  expect(requests.map(hasImage)).toEqual([true, false, true]);
  expect(notices).toEqual([]);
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
test("beim Versuch ohne Bilder rücken keine älteren nach", async () => {
  const { engine, requests, images } = await setup([done, [{ type: "error", message: "invalid image input" }], done]);
  const saved = await Promise.all(["1", "2", "3", "4", "5", "6"].map((id) => images.save({ bytes: Buffer.from(id), width: 1, height: 1, ext: "png" }, `${id}.png`)));
  await engine.runTurn({ prompt: "erst", images: saved.slice(0, 3) });
  await engine.runTurn({ prompt: "dann", images: saved.slice(3) });
  expect(requests.map(hasImage)).toEqual([true, true, false]);
});
test("passen nicht alle Bilder ins Fenster, erfahren es Nutzer und Modell", async () => {
  const { engine, requests, images, notices } = await setup([done], 8192);
  const saved = await Promise.all(["1", "2", "3", "4"].map((id) => images.save({ bytes: Buffer.from(id), width: 1280, height: 1280, ext: "png" }, `${id}.png`)));
  await engine.runTurn({ prompt: "vergleiche", images: saved });
  const text = JSON.stringify(requests[0].messages);
  expect(text).toContain("[Bild: 1.png, kein Platz in dieser Anfrage. Nicht danach suchen, sondern dem Nutzer sagen, wenn es fehlt]");
  const shown = requests[0].messages[0].parts.filter((p) => p.type === "image").length;
  expect(notices).toEqual([`[Nur ${shown} von 4 Bildern passen ins Kontextfenster des Modells, die übrigen sieht es nicht.]`]);
});
test("liest das Modell zu viele Bilder auf einmal, soll es die übrigen einzeln lesen", async () => {
  const { engine, requests } = await setup([["a", "b", "a", "b", "a"].map((name, i) => read(String(i), `${name}.png`)), done]);
  await engine.runTurn({ prompt: "vergleiche" });
  expect(JSON.stringify(requests[1].messages)).toContain("[Bild: a.png, kein Platz in dieser Anfrage. Bei Bedarf einzeln noch einmal lesen]");
});

test("das Bildmodell kommt nur bei Anfragen mit Bild zum Einsatz", async () => {
  const { engine, requests } = await setup([[read("1", "a.png")], done], undefined, "mit-bild");
  await engine.runTurn({ prompt: "sieh dir a.png an" });
  expect(requests.map((r) => r.model === "mit-bild")).toEqual([false, true]);
});
