import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, realpath, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { imageSize } from "@/core/images";

export type PictureType = "png" | "jpg" | "svg";
export interface Picture { src: string; width?: number; height?: number }

const MAX_TOTAL = 20_000_000;
const FILE = /^[0-9a-f]{16}\.(png|jpg|svg)$/;
const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", svg: "image/svg+xml" };
/** Nur genau diese Form und nichts davor, was daraus einen anderen Ort machte */
const NAMES = /(?<![\w./\\%-])bilder\/([0-9a-f]{16}\.(?:png|jpg|svg))(?![\w.%-])/g;

/** Der Ordner, wenn er wirklich im Entwurf liegt */
async function folder(design: string): Promise<string | undefined> {
  const dir = join(design, "bilder");
  try { return (await realpath(dir)) === dir ? dir : undefined; } catch { return undefined; }
}
const files = async (dir: string) => (await readdir(dir)).filter((file) => FILE.test(file)).sort();

async function read(dir: string, file: string): Promise<Buffer | undefined> {
  try { return (await realpath(join(dir, file))) === join(dir, file) ? await readFile(join(dir, file)) : undefined; } catch { return undefined; }
}

/** Gibt den Namen zurück, unter dem der Entwurf das Bild nennt. Gelöscht wird nie etwas: Alte Fassungen brauchen es. */
export async function savePicture(design: string, bytes: Uint8Array, type: PictureType): Promise<string> {
  await mkdir(join(design, "bilder"), { recursive: true });
  const dir = await folder(design);
  if (!dir) throw new Error("bilder/ zeigt aus dem Entwurf heraus.");
  const file = `${createHash("sha256").update(bytes).digest("hex").slice(0, 16)}.${type}`;
  const sizes = await Promise.all((await files(dir)).filter((other) => other !== file).map((other) => stat(join(dir, other)).then((s) => s.size)));
  if (sizes.reduce((sum, size) => sum + size, bytes.length) > MAX_TOTAL) throw new Error("Die Bilder eines Entwurfs dürfen zusammen höchstens 20 MB groß sein.");
  await writeFile(join(dir, file), bytes);
  return `bilder/${file}`;
}

export async function listPictures(design: string): Promise<Picture[]> {
  const dir = await folder(design);
  if (!dir) return [];
  return Promise.all((await files(dir)).map(async (file): Promise<Picture> => ({ src: `bilder/${file}`, ...(file.endsWith(".svg") ? {} : await imageSize((await read(dir, file)) ?? new Uint8Array()).catch(() => ({}))) })));
}

/** Setzt die Bilder selbst ein. Was es im Ordner dieses Entwurfs nicht gibt, bleibt als Name stehen. */
export async function inlinePictures(design: string, html: string): Promise<string> {
  const wanted = new Set([...html.matchAll(NAMES)].map((match) => match[1]));
  const dir = wanted.size ? await folder(design) : undefined;
  if (!dir) return html;
  const data = new Map<string, string>();
  for (const file of wanted) {
    const bytes = await read(dir, file);
    if (bytes) data.set(file, `data:${MIME[file.split(".")[1]]};base64,${bytes.toString("base64")}`);
  }
  return html.replace(NAMES, (name, file: string) => data.get(file) ?? name);
}

export const missingPictures = (inlined: string) => [...new Set([...inlined.matchAll(NAMES)].map((match) => match[0]))];
