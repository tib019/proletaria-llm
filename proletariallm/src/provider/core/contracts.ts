import type { RuntimeMessage } from "@/shared/types";

export type ProviderCapabilityKey =
  | "supports_streaming"
  | "supports_tools"
  | "supports_parallel_tools"
  | "supports_json_mode"
  | "supports_structured_output"
  | "supports_reasoning"
  | "supports_vision"
  | "supports_long_context"
  | "supports_local_execution";

export interface ProviderCapabilities {
  supported: ProviderCapabilityKey[];
  latencyProfile?: "low" | "medium" | "high";
  costProfile?: "free" | "cheap" | "medium" | "expensive";
  locality?: "local" | "remote" | "hybrid";
}

export interface ProviderToolDefinition {
  name: string;
  description: string;
  inputSchema?: Record<string, unknown>;
}

export interface ProviderProbeResult {
  ok: boolean;
  message: string;
  details?: Record<string, unknown>;
}

export interface ProviderRequest {
  model: string;
  messages: RuntimeMessage[];
  systemPrompt?: string;
  allowTools?: boolean;
  tools?: ProviderToolDefinition[];
}

export type ProviderStreamEvent =
  | {
      type: "text_delta";
      text: string;
    }
  | {
      type: "tool_call";
      toolName: string;
      toolCallId: string;
      input: Record<string, unknown>;
    }
  | {
      type: "reasoning_delta";
      text: string;
    }
  | {
      type: "completed";
    }
  | {
      type: "error";
      message: string;
    };

export interface ProviderAdapter {
  id: string;
  capabilities: ProviderCapabilities;
  stream(request: ProviderRequest): AsyncIterable<ProviderStreamEvent>;
  probe?(): Promise<ProviderProbeResult>;
}
