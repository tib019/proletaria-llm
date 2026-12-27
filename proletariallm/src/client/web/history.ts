import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { createPersistencePaths } from "@/persistence/storage";
import type { ImageRef, RuntimeMessage } from "@/shared/types";
import type { SessionState } from "@/state/session";
import { applyEvent, ATTACHED, emptyState, type SessionSummary, type UiEvent, type UiItem } from "./state";

const MAX_SESSIONS = 50;
export const MAX_TITLE = 80;
const PROVIDER_ERROR = "[Provider-Fehler] ";

const textOf = (message: RuntimeMessage) => message.parts.map((part) => (part.type === "text" ? part.text : "")).join("");

/** Nur, was der Nutzer selbst geschrieben hat, ohne angehängte Hinweise der Runtime. */
function typedText(message: RuntimeMessage): string {
  if (message.role !== "user" || message.metadata?.source !== "user") return "";
  return textOf(message).split("<system-reminder>")[0].trim();
}

/** Bilder, die der Nutzer selbst angehängt hat. */
function attachedImages(message: RuntimeMessage): ImageRef[] {
  if (message.role !== "user" || message.metadata?.source !== "user") return [];
  return message.parts.flatMap((part) => (part.type === "image" ? [{ id: part.id, name: part.name, width: part.width, height: part.height }] : []));
}

export function itemsFromMessages(messages: RuntimeMessage[]): UiItem[] {
  const results = new Map(messages.flatMap((m) => m.parts).flatMap((part) => (part.type === "tool_result" ? [[part.toolCallId, part] as const] : [])));
  const events = messages.flatMap((message): UiEvent[] => {
    const typed = typedText(message);
    const images = attachedImages(message);
    if (typed || images.length) return [{ type: "user", text: typed, images }];
    if (message.role !== "assistant") return [];
    const text = textOf(message);
    if (text.startsWith(PROVIDER_ERROR)) return [{ type: "notice", text: text.slice(PROVIDER_ERROR.length), level: "error" }];
    return [
      ...(text.trim() ? [{ type: "text" as const, text }] : []),
      ...message.parts.flatMap((part): UiEvent[] => {
        if (part.type !== "tool_call") return [];
        const result = results.get(part.toolCallId);
        return [
          { type: "tool_start", name: part.toolName, input: part.input },
          { type: "tool_end", status: result && !result.isError ? "completed" : "failed", output: result?.output ?? "" }
        ];
      })
    ];
  });
  return events.reduce(applyEvent, emptyState()).items;
}

/** Der Auftrag ohne die Liste der Anhänge; besteht er nur daraus, bleibt sie. */
const titleText = (message: RuntimeMessage) => { const typed = typedText(message); return typed.replace(ATTACHED, "").trim() || typed; };

/** Sitzungen dieses Ordners, neueste zuerst. Leere und unlesbare Dateien fehlen. */
export async function listSessions(cwd: string, max = MAX_SESSIONS): Promise<SessionSummary[]> {
  const { sessionsDir } = createPersistencePaths(cwd);
  const files = (await readdir(sessionsDir).catch(() => [])).filter((name) => name.endsWith(".json"));
  const sessions = await Promise.all(files.map(async (file): Promise<SessionSummary | undefined> => {
    try {
      const session = JSON.parse(await readFile(join(sessionsDir, file), "utf8")) as SessionState;
      const typed = session.messages.map((m) => titleText(m) || attachedImages(m).map((image) => `Bild: ${image.name}`)[0]).find(Boolean)?.replace(/\s+/g, " ");
      const title = typed && (typeof session.context.title === "string" && session.context.title.trim() || typed);
      // Die Kennung wird später zum Dateinamen: Sie muss zur Datei passen, sonst könnte eine präparierte Datei nach draußen zeigen
      if (!title || `${session.id}.json` !== file || typeof session.context.lastUpdatedAt !== "string") return undefined;
      return { id: session.id, title: title.length > MAX_TITLE ? `${title.slice(0, MAX_TITLE - 1)}…` : title, updatedAt: session.context.lastUpdatedAt, messages: session.messages.length, ...(typeof session.context.branch === "string" ? { branch: session.context.branch } : {}) };
    } catch { return undefined; }
  }));
  return sessions.filter((s) => s !== undefined).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, max);
}
