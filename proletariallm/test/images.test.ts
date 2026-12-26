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
