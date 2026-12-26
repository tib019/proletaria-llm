import type { AgentId, SessionId } from "./ids";

export type MessageRole = "system" | "user" | "assistant" | "tool";

export interface ImageRef {
  /** Dateiname in der Ablage: <sha256>.png oder .jpg */
  id: string;
  name: string;
  width: number;
  height: number;
}

export interface ImagePart extends ImageRef {
  type: "image";
  /** Vom Modellserver abgelehnt: bleibt sichtbar, geht aber nicht noch einmal mit */
  rejected?: boolean;
  /** Daten-URL, nur in der fertigen Anfrage, nie in der Sitzung */
  data?: string;
}

export type MessageContentPart =
  | {
      type: "text";
      text: string;
    }
  | ImagePart
  | {
      type: "tool_call";
      toolName: string;
      toolCallId: string;
      input: Record<string, unknown>;
    }
  | {
      type: "tool_result";
      toolName: string;
      toolCallId: string;
      output: string;
      isError?: boolean;
    };

export interface BaseMessage {
  id: string;
  role: MessageRole;
  createdAt: string;
  parts: MessageContentPart[];
  sessionId?: SessionId;
  agentId?: AgentId;
  metadata?: {
    source?:
      | "bootstrap"
      | "system"
      | "user"
      | "assistant"
      | "tool"
      | "summary";
    visibility?: "normal" | "hidden_from_model";
  };
}

export interface SystemMessage extends BaseMessage {
  role: "system";
}

export interface UserMessage extends BaseMessage {
  role: "user";
}

export interface AssistantMessage extends BaseMessage {
  role: "assistant";
}

export interface ToolMessage extends BaseMessage {
  role: "tool";
}

export type RuntimeMessage =
  | SystemMessage
  | UserMessage
  | AssistantMessage
  | ToolMessage;
