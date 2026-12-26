import { prepareImages, selectImages } from "@/core/images/select";
import { createAssistantTurnMessage, createToolResultMessage, createUserMessage, createUserTextMessage } from "@/shared/messages";
import { asSessionId, type ImageRef } from "@/shared/types";
import { appendSessionMessage, compactSessionState, createSessionState, historyChars } from "@/state/session";
import { historyBudgetChars, maxImageTokens } from "@/core/agent/contextBudget";
import { lastPrompt } from "@/core/app/boot";
import { expect, test } from "bun:test";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { createImageStore, imageTokens, normalizeImage } from "@/core/images";
import { tempDir } from "./helpers";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64");
const GIF = Buffer.from("R0lGODlhAQABAIAAAP8AAP///yH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==", "base64");
const { Image } = Bun as unknown as { Image: new (bytes: Uint8Array) => { resize(w: number, h: number, o: { fit: "fill" }): { png(): { bytes(): Promise<Uint8Array> } } } };
const png = (w: number, h: number) => new Image(PNG).resize(w, h, { fit: "fill" }).png().bytes();

test("große Bilder werden auf 1280 verkleinert, kleine nicht vergrößert", async () => {
  expect(await normalizeImage(await png(2000, 1000))).toMatchObject({ width: 1280, height: 640, ext: "png" });
  expect(await normalizeImage(PNG)).toMatchObject({ width: 1, height: 1 });
});
test("GIF wird PNG, weil der Modellserver GIF ablehnt", async () => {
  const image = await normalizeImage(GIF);
  expect(image.ext).toBe("png");
  expect(Buffer.from(image.bytes.slice(1, 4)).toString()).toBe("PNG");
});
test("Fotos bleiben JPEG", async () => {
  const { Image } = Bun as unknown as { Image: new (bytes: Uint8Array) => { jpeg(): { bytes(): Promise<Uint8Array> } } };
  const photo = await new Image(await png(1600, 800)).jpeg().bytes();
  expect(await normalizeImage(photo)).toMatchObject({ width: 1280, height: 640, ext: "jpg" });
});
test("kein Bild, halbes Bild und zu große Datei werden abgelehnt", async () => {
  await expect(normalizeImage(Buffer.from("kein bild"))).rejects.toThrow("kein lesbares Bild");
  const whole = await png(300, 300);
  await expect(normalizeImage(whole.slice(0, whole.length / 2))).rejects.toThrow("kein lesbares Bild");
  await expect(normalizeImage(new Uint8Array(5 * 1024 * 1024 + 1))).rejects.toThrow("größer als 5 MB");
});
test("Ablage: gleiches Bild nur einmal, Name bereinigt", async () => {
  const dir = join(await tempDir(), "images");
  const store = createImageStore(dir);
  const a = await store.save(await normalizeImage(PNG), "C:\\Bilder\\a]\n.png");
  const b = await store.save(await normalizeImage(PNG), "b.png");
  expect(a.id).toBe(b.id);
  expect(a.id).toMatch(/^[0-9a-f]{64}\.png$/);
  expect(a.name).toBe("a.png");
  expect(await readdir(dir)).toEqual([a.id]);
  expect((await store.load(a.id))?.type).toBe("image/png");
});
test("eine fremde Kennung erreicht keine andere Datei", async () => {
  const root = await tempDir();
  await Bun.write(join(root, "geheim.png"), PNG);
  const store = createImageStore(join(root, "images"));
  expect(await store.load("../geheim.png")).toBeUndefined();
  expect(await store.load(`${"a".repeat(64)}.png`)).toBeUndefined();
});
test("Kosten nach Fläche", () => {
  expect(imageTokens({ width: 1280, height: 1280 })).toBe(1610);
  expect(imageTokens({ width: 1280, height: 800 })).toBe(1010);
});

const sid = asSessionId("s1");
const ref = (n: number): ImageRef => ({ id: `${String(n).repeat(64)}.png`, name: `${n}.png`, width: 1280, height: 1280 });
const withImage = (n: number, source: "user" | "tool" = "user") => createUserMessage(sid, `Frage ${n}`, [ref(n)], { source, visibility: "normal" });

test("nur die letzten vier Bilder gehen mit, bei wenig Platz weniger, das neueste immer", () => {
  const messages = [1, 2, 3, 4, 5].map((n) => withImage(n));
  const names = (max: number) => selectImages(messages, max).map((p) => p.name);
  expect(names(100_000)).toEqual(["5.png", "4.png", "3.png", "2.png"]);
  expect(names(3300)).toEqual(["5.png", "4.png"]);
  expect(names(10)).toEqual(["5.png"]);
});
test("Anfrage: ältere, gelöschte und abgelehnte Bilder werden zu Text, die Sitzung bleibt unverändert", async () => {
  const store = createImageStore(join(await tempDir(), "images"));
  const saved = await store.save(await normalizeImage(PNG), "da.png");
  const messages = [createUserMessage(sid, "sieh", [ref(7), saved], { source: "user", visibility: "normal" })];
  const parts = (await prepareImages(messages, store, 100_000))[0].parts;
  expect(parts[1]).toEqual({ type: "text", text: "[Bild: 7.png, nicht mehr vorhanden]" });
  expect(parts[2]).toMatchObject({ type: "image", data: expect.stringMatching(/^data:image\/png;base64,/) });
  expect(JSON.stringify(messages)).not.toContain("base64");
  const old = (await prepareImages([1, 2, 3, 4, 5].map((n) => withImage(n)), store, 100_000))[0].parts;
  expect(old[1]).toEqual({ type: "text", text: "[Bild: 1.png, kein Platz in dieser Anfrage. Nicht danach suchen, sondern dem Nutzer sagen, wenn es fehlt]" });
});
test("Budget: Bilder zählen in Token, nicht in Zeichen", () => {
  const options = { contextTokens: 32768, outputReserveTokens: 8192, charsPerToken: 3 };
  expect(historyBudgetChars(0, options) - historyBudgetChars(0, { ...options, imageTokens: 1610 })).toBe(1610 * 3);
  const session = appendSessionMessage(createSessionState(sid, "/x"), withImage(1));
  expect(historyChars(session)).toBe("Frage 1".length);
});
test("Kürzen schneidet nicht zwischen Auftrag und Bild aus einem Werkzeug", () => {
  let session = createSessionState(sid, "/x");
  for (const m of [
    createUserMessage(sid, "Auftrag", [], { source: "user", visibility: "normal" }),
    createAssistantTurnMessage(sid, "", [{ toolName: "read", toolCallId: "1", input: { file_path: "a.png" } }], { source: "assistant", visibility: "normal" }),
    createToolResultMessage(sid, "read", "1", "x".repeat(9000), false, { source: "tool", visibility: "normal" }),
    withImage(1, "tool")
  ]) session = appendSessionMessage(session, m);
  const kept = compactSessionState(session, 5000).messages;
  expect(kept[0].parts[0]).toMatchObject({ text: "Auftrag" });
  expect(kept).toHaveLength(4);
});
test("Kürzen mitten im Auftrag verliert das angehängte Bild nicht an eine Erinnerung der Runtime", () => {
  const id = asSessionId("s1");
  const image = { id: `${"a".repeat(64)}.png`, name: "schirm.png", width: 10, height: 10 };
  const messages = [
    createUserMessage(id, "bau das nach", [image], { source: "user", visibility: "normal" }),
    createToolResultMessage(id, "read", "1", "x".repeat(9000), false, { source: "tool", visibility: "normal" }),
    createUserTextMessage(id, "Token-Limit erreicht, mach weiter", { source: "system", visibility: "normal" })
  ];
  const session = { ...createSessionState(id, "/tmp"), messages };
  expect(compactSessionState(session, 2000).messages[0].parts).toContainEqual(expect.objectContaining({ type: "image", name: "schirm.png" }));
});
test("Bilder sprengen auch ein kleines Fenster nicht: der feste Anteil geht vorher ab", () => {
  const fixed = 4000;
  expect(maxImageTokens(8192, fixed)).toBe(Math.floor((8192 - 1536 - fixed) / 2));
  expect(maxImageTokens(2048, fixed)).toBe(0);
  expect(maxImageTokens(32768, fixed)).toBeGreaterThan(4 * imageTokens({ width: 1280, height: 1280 }));
});
test("die letzte Eingabe nennt das Bild, wenn kein Text dabei war", () => {
  const image = { id: `${"a".repeat(64)}.png`, name: "schirm.png", width: 1, height: 1 };
  const message = (text: string) => createUserMessage(sid, text, [image], { source: "user", visibility: "normal" });
  expect(lastPrompt([message("")])).toBe("Bild: schirm.png");
  expect(lastPrompt([message("sieh mal")])).toBe("sieh mal");
  expect(lastPrompt([])).toBe("keine");
});
