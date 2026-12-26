import { MAX_EDGE, MAX_IMAGES } from "@/core/images/limits";
import type { UiUpload } from "../state";

export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
/** Darüber wird aus dem PNG ein JPEG, damit vier Bilder zusammen in eine Nachricht passen. */
const MAX_PNG_BYTES = 1024 * 1024;

/** Nimmt nur Bilder und nur so viele, wie noch Platz haben. */
export function pickImages(files: Iterable<File>, have: number): { files: File[]; problem?: string } {
  const all = [...files];
  const images = all.filter((file) => IMAGE_TYPES.includes(file.type));
  const picked = images.slice(0, Math.max(0, MAX_IMAGES - have));
  if (picked.length < images.length) return { files: picked, problem: `Höchstens ${MAX_IMAGES} Bilder je Nachricht.` };
  if (images.length < all.length) return { files: picked, problem: "Nur PNG, JPEG, WebP und GIF." };
  return { files: picked };
}

export function fitSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, MAX_EDGE / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

const toBlob = (canvas: HTMLCanvasElement, type: string, quality?: number) => new Promise<Blob>((resolve, reject) => {
  canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("leer"))), type, quality);
});

const toBase64 = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(",")[1]);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

/** Verkleinert im Browser, damit kein riesiges Foto über die Leitung muss. */
export async function toUpload(file: File): Promise<UiUpload> {
  try {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    Object.assign(canvas, fitSize(bitmap.width, bitmap.height));
    const context = canvas.getContext("2d")!;
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    let blob = await toBlob(canvas, "image/png");
    if (blob.size > MAX_PNG_BYTES) {
      // JPEG kennt keine Durchsicht: Weiß unter das Bild legen, sonst wird sie schwarz
      context.globalCompositeOperation = "destination-over";
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      blob = await toBlob(canvas, "image/jpeg", 0.9);
    }
    return { name: file.name, type: blob.type as UiUpload["type"], data: await toBase64(blob) };
  } catch { throw new Error(`${file.name} ließ sich nicht lesen.`); }
}
