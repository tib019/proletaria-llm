import type { RuntimeMessage, SessionId } from "@/shared/types";
import type { SessionState } from "./types";

const LEGACY_BOOT_SYSTEM_PROMPT =
  "You are the early ProletariaLLM core. Stay concise and operational.";
const LEGACY_BOOT_USER_PROMPT = "Bring the A3 migration checkpoint online.";
/**
 * Rückfallwert, wenn kein Budget übergeben wird. Der Agent-Loop rechnet das echte Budget aus dem
 * Kontextfenster (core/agent/contextBudget.ts); 160.000 Zeichen hätten Ollamas Fenster weit überschritten.
 */
const DEFAULT_CONTEXT_CHARS = Number(process.env.PROLETARIA_CONTEXT_CHARS ?? 18_000);

export function createSessionState(id: SessionId, cwd: string, projectRoot?: string): SessionState {
  const now = new Date().toISOString();

  return {
    id,
    context: {
      cwd,
      projectRoot,
      startedAt: now,
      lastUpdatedAt: now
    },
    messages: [],
    artifacts: {
      touchedPaths: [],
      generatedArtifacts: []
    }
  };
}

export function updateSessionTimestamp(session: SessionState): SessionState {
  return {
    ...session,
    context: {
      ...session.context,
      lastUpdatedAt: new Date().toISOString()
    }
  };
}

export function appendSessionMessage(
  session: SessionState,
  message: RuntimeMessage
): SessionState {
  return updateSessionTimestamp({
    ...session,
    messages: [...session.messages, message]
  });
}

export function replaceSessionMessages(
  session: SessionState,
  messages: RuntimeMessage[]
): SessionState {
  return updateSessionTimestamp({
    ...session,
    messages
  });
}

function isLegacyBootstrapMessage(message: RuntimeMessage): boolean {
  for (const part of message.parts) {
    if (part.type === "text") {
      if (part.text === LEGACY_BOOT_SYSTEM_PROMPT || part.text === LEGACY_BOOT_USER_PROMPT) {
        return true;
      }

      if (part.text.includes("A3 proves the new agent loop can move through the provider contract.")) {
        return true;
      }
    }

    if (
      part.type === "tool_call" &&
      part.toolName === "search_files" &&
      part.input.query === "export"
    ) {
      return true;
    }

    if (
      part.type === "tool_result" &&
      part.toolName === "search_files" &&
      part.output.includes("export interface AppConfig")
    ) {
      return true;
    }
  }

  return false;
}

function createHistoryDigest(messages: RuntimeMessage[]): string {
  const userPrompts = messages
    .filter((message) => message.role === "user")
    .flatMap((message) => message.parts)
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .slice(-3);

  const recentPrompts =
    userPrompts.length > 0 ? ` Recent user prompts: ${userPrompts.join(" | ")}` : "";

  return `Compacted ${messages.length} earlier messages from session history.${recentPrompts}`;
}

function messageChars(message: RuntimeMessage): number {
  return message.parts.reduce((n, part) => {
    if (part.type === "text") return n + part.text.length;
    if (part.type === "tool_result") return n + part.output.length;
    return n + JSON.stringify(part.input).length + part.toolName.length;
  }, 0);
}

export function needsCompaction(session: SessionState, budgetChars = DEFAULT_CONTEXT_CHARS): boolean {
  return session.messages.reduce((n, m) => n + messageChars(m), 0) > budgetChars;
}

/**
 * Kürzt den Verlauf auf das Zeichenbudget. Geschnitten wird nur an einer Nutzer-Nachricht,
 * damit kein Tool-Ergebnis ohne seinen Tool-Aufruf übrig bleibt (sonst lehnt die API ab).
 */
export function compactSessionState(session: SessionState, budgetChars = DEFAULT_CONTEXT_CHARS): SessionState {
  const cleanedMessages = session.messages.filter((message) => !isLegacyBootstrapMessage(message));
  const total = cleanedMessages.reduce((n, m) => n + messageChars(m), 0);

  if (total <= budgetChars) {
    return {
      ...replaceSessionMessages(session, cleanedMessages),
      context: {
        ...session.context,
        lastCompactedAt:
          cleanedMessages.length !== session.messages.length
            ? new Date().toISOString()
            : session.context.lastCompactedAt
      }
    };
  }

  let kept = 0;
  let cut = cleanedMessages.length;
  for (let i = cleanedMessages.length - 1; i >= 0; i -= 1) {
    kept += messageChars(cleanedMessages[i]);
    if (kept > budgetChars) break;
    if (cleanedMessages[i].role === "user") cut = i;
  }
  if (cut === cleanedMessages.length) {
    const lastUser = cleanedMessages.map((m) => m.role).lastIndexOf("user");
    cut = lastUser >= 0 ? lastUser : 0;
  }

  const retainedMessages = cleanedMessages.slice(cut);
  const compactedMessages = cleanedMessages.slice(0, cut);
  const previous = session.context.historyDigest ? `${session.context.historyDigest}\n` : "";

  return {
    ...replaceSessionMessages(session, retainedMessages),
    context: {
      ...session.context,
      historyDigest: `${previous}${createHistoryDigest(compactedMessages)}`.slice(-4000),
      lastCompactedAt: new Date().toISOString()
    }
  };
}

export type { SessionArtifacts, SessionContext, SessionState } from "./types";
