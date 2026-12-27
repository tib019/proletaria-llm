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
  /** "off" schaltet das Denken ab, sofern das Modell es kann; ohne Angabe entscheidet der Server */
  reasoning?: "on" | "off";
  /** Obergrenze für Denken + Antwort, damit ein Durchlauf nie das ganze Fenster verbraucht */
  maxOutputTokens?: number;
  /** Bricht die laufende Antwort ab */
  signal?: AbortSignal;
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
      /** Der Aufruf entsteht noch. Ollama liefert ihn erst fertig, dort bleibt diese Meldung aus */
      type: "tool_progress";
      toolName: string;
      path?: string;
      /** bisher geschriebene Zeichen */
      chars: number;
    }
  | {
      type: "reasoning_delta";
      text: string;
    }
  | {
      type: "completed";
      /** "length" = am Token-Limit abgeschnitten */
      finishReason?: string;
      /** Vom Server gezählte Tokens der Anfrage */
      promptTokens?: number;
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
  /** Kann das Modell Bilder sehen? undefined, wenn der Server es nicht verrät */
  vision?(model: string): Promise<boolean | undefined>;
}
