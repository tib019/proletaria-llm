import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ImageRef } from "@/shared/types";
import { MAX_EDGE, MAX_IMAGE_BYTES } from "./limits";

export * from "./limits";

export interface NormalizedImage {
  bytes: Uint8Array;
  width: number;
  height: number;
  ext: "png" | "jpg";
}

/** Bun.Image ist noch nicht in bun-types; hier einmal der eigene Typ. */
type BunImage = {
  metadata(): Promise<{ width: number; height: number; format: string }>;
  resize(width: number, height: number, options: { fit: "inside"; withoutEnlargement: boolean }): BunImage;
  png(): { bytes(): Promise<Uint8Array> };
  jpeg(options: { quality: number }): { bytes(): Promise<Uint8Array> };
};

function bunImage(): { Image: new (bytes: Uint8Array) => BunImage } | undefined {
  const Image = (Bun as unknown as { Image?: new (bytes: Uint8Array) => BunImage }).Image;
  return Image ? { Image } : undefined;
}

export async function normalizeImage(bytes: Uint8Array): Promise<NormalizedImage> {
  if (bytes.length > MAX_IMAGE_BYTES) {
    throw new Error("Das Bild ist größer als 5 MB.");
  }
  const image = bunImage();
  if (!image) {
    throw new Error("Für Bilder wird Bun 1.5 oder neuer gebraucht.");
  }
  let out: Uint8Array;
  try {
    const decoded = new image.Image(bytes);
    const meta = await decoded.metadata();
    // "inside" ohne Vergrößerung skaliert proportioniert, ohne zu strecken oder zu beschneiden.
    const resized = decoded.resize(MAX_EDGE, MAX_EDGE, { fit: "inside", withoutEnlargement: true });
    const ext: "png" | "jpg" = meta.format === "jpeg" ? "jpg" : "png";
    out = ext === "jpg" ? await resized.jpeg({ quality: 88 }).bytes() : await resized.png().bytes();
  } catch {
    throw new Error("Das ist kein lesbares Bild.");
  }
  const result = await new image.Image(out).metadata();
  return { bytes: out, width: result.width, height: result.height, ext: result.format === "jpeg" ? "jpg" : "png" };
}

export async function imageSize(bytes: Uint8Array): Promise<{ width: number; height: number }> {
  const image = bunImage();
  if (!image) throw new Error("Für Bilder wird Bun 1.5 oder neuer gebraucht.");
  const { width, height } = await new image.Image(bytes).metadata();
  return { width, height };
}

export interface StoredImage { bytes: Uint8Array; type: "image/png" | "image/jpeg" }

export interface ImageStore {
  save(image: NormalizedImage, name: string): Promise<ImageRef>;
  load(id: string): Promise<StoredImage | undefined>;
}

const ID_PATTERN = /^[0-9a-f]{64}\.(png|jpg)$/;

function cleanName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const cleaned = base
    // Steuerzeichen und eckige Klammern entfernen.
    .replace(/[\x00-\x1f\x7f[\]]/g, "")
    .trim();
  const result = cleaned.slice(0, 80).trim();
  return result.length > 0 ? result : "Bild";
}

export function createImageStore(dir: string): ImageStore {
  return {
    async save(image: NormalizedImage, name: string): Promise<ImageRef> {
      const id = `${createHash("sha256").update(image.bytes).digest("hex")}.${image.ext}`;
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, id), image.bytes);
      return { id, name: cleanName(name), width: image.width, height: image.height };
    },
    async load(id: string) {
      if (!ID_PATTERN.test(id)) return undefined;
      const type = id.endsWith(".png") ? "image/png" : "image/jpeg";
      try {
        return { bytes: await readFile(join(dir, id)), type };
      } catch {
        return undefined;
      }
    }
  };
}

export function imageTokens(size: { width: number; height: number }): number {
  return Math.ceil((size.width * size.height) / 1024) + 10;
}
