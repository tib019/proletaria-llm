import type { ImagePart, MessageContentPart, RuntimeMessage } from "@/shared/types";
import { imageTokens, MAX_IMAGES, type ImageStore } from "./index";

/** Die Bilder, die in die nächste Anfrage kommen, neueste zuerst. Das neueste geht immer mit. */
export function selectImages(messages: RuntimeMessage[], maxTokens: number): ImagePart[] {
  const newest = messages.flatMap((m) => m.parts).filter((part) => part.type === "image" && !part.rejected).reverse() as ImagePart[];
  const chosen: ImagePart[] = [];
  let used = 0;
  for (const image of newest.slice(0, MAX_IMAGES)) {
    used += imageTokens(image);
    if (chosen.length > 0 && used > maxTokens) break;
    chosen.push(image);
  }
  return chosen;
}

/** Setzt die gewählten Bilder ein und ersetzt alle anderen durch eine Textzeile. Die Sitzung bleibt unverändert. */
export async function prepareImages(messages: RuntimeMessage[], store: ImageStore, maxTokens: number): Promise<RuntimeMessage[]> {
  const chosen = new Set<MessageContentPart>(selectImages(messages, maxTokens));
  const prepare = async (part: MessageContentPart, fromTool: boolean): Promise<MessageContentPart> => {
    if (part.type !== "image") return part;
    const instead = (why: string): MessageContentPart => ({ type: "text", text: `[Bild: ${part.name}, ${why}]` });
    if (part.rejected) return instead("vom Modellserver abgelehnt");
    if (!chosen.has(part)) return instead(fromTool ? "kein Platz in dieser Anfrage. Bei Bedarf einzeln noch einmal lesen" : "kein Platz in dieser Anfrage. Nicht danach suchen, sondern dem Nutzer sagen, wenn es fehlt");
    const file = await store.load(part.id);
    return file ? { ...part, data: `data:${file.type};base64,${Buffer.from(file.bytes).toString("base64")}` } : instead("nicht mehr vorhanden");
  };
  return Promise.all(messages.map(async (message): Promise<RuntimeMessage> =>
    message.parts.some((part) => part.type === "image") ? { ...message, parts: await Promise.all(message.parts.map((part) => prepare(part, message.metadata?.source === "tool"))) } : message));
}
