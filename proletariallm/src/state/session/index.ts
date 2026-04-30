import type { RuntimeMessage, SessionId } from "@/shared/types";
import type { SessionState } from "./types";

const LEGACY_BOOT_SYSTEM_PROMPT =
  "You are the early ProletariaLLM core. Stay concise and operational.";
const LEGACY_BOOT_USER_PROMPT = "Bring the A3 migration checkpoint online.";
const MAX_CONTEXT_MESSAGES = 6;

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

export function compactSessionState(session: SessionState): SessionState {
  const cleanedMessages = session.messages.filter((message) => !isLegacyBootstrapMessage(message));

  if (cleanedMessages.length <= MAX_CONTEXT_MESSAGES) {
    return {
      ...replaceSessionMessages(session, cleanedMessages),
      context: {
        ...session.context,
        historyDigest: undefined,
        lastCompactedAt:
          cleanedMessages.length !== session.messages.length
            ? new Date().toISOString()
            : session.context.lastCompactedAt
      }
    };
  }

  const retainedMessages = cleanedMessages.slice(-MAX_CONTEXT_MESSAGES);
  const compactedMessages = cleanedMessages.slice(0, -MAX_CONTEXT_MESSAGES);

  return {
    ...replaceSessionMessages(session, retainedMessages),
    context: {
      ...session.context,
      historyDigest: createHistoryDigest(compactedMessages),
      lastCompactedAt: new Date().toISOString()
    }
  };
}

export type { SessionArtifacts, SessionContext, SessionState } from "./types";
