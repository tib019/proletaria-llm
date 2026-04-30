import type {
  ProviderAdapter,
  ProviderCapabilities,
  ProviderRequest,
  ProviderStreamEvent
} from "@/provider/core/contracts";
import type { RuntimeMessage } from "@/shared/types";

interface OpenAICompatibleAdapterOptions {
  id?: string;
  baseUrl: string;
  apiKey?: string;
  defaultHeaders?: Record<string, string>;
}

interface OpenAICompatibleToolCall {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
}

interface OpenAICompatibleMessage {
  role: "system" | "user" | "assistant" | "tool";
  content?: string | null;
  tool_calls?: OpenAICompatibleToolCall[];
  tool_call_id?: string;
}

interface OpenAICompatibleResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
      tool_calls?: OpenAICompatibleToolCall[];
    };
  }>;
  error?: {
    message?: string;
  };
}

function extractText(message: RuntimeMessage): string {
  return message.parts
    .flatMap((part) => {
      if (part.type === "text") {
        return [part.text];
      }

      if (part.type === "tool_result") {
        return [part.output];
      }

      return [];
    })
    .join("\n")
    .trim();
}

function toOpenAICompatibleMessages(messages: RuntimeMessage[]): OpenAICompatibleMessage[] {
  const normalizedMessages: OpenAICompatibleMessage[] = [];

  for (const message of messages) {
    if (message.role === "assistant") {
      const toolCalls = message.parts
        .filter((part) => part.type === "tool_call")
        .map((part) => ({
          id: part.toolCallId,
          type: "function" as const,
          function: {
            name: part.toolName,
            arguments: JSON.stringify(part.input)
          }
        }));

      if (toolCalls.length > 0) {
        const content = extractText(message);
        normalizedMessages.push({
          role: "assistant",
          content: content || null,
          tool_calls: toolCalls
        });
        continue;
      }
    }

    if (message.role === "tool") {
      const toolResult = message.parts.find((part) => part.type === "tool_result");
      if (toolResult) {
        normalizedMessages.push({
          role: "tool",
          tool_call_id: toolResult.toolCallId,
          content: toolResult.output
        });
        continue;
      }
    }

    normalizedMessages.push({
      role:
        message.role === "system"
          ? "system"
          : message.role === "user"
            ? "user"
            : "assistant",
      content: extractText(message)
    });
  }

  return normalizedMessages;
}

export class OpenAICompatibleAdapter implements ProviderAdapter {
  id: string;

  capabilities: ProviderCapabilities = {
    supported: [
      "supports_streaming",
      "supports_tools",
      "supports_json_mode",
      "supports_structured_output"
    ],
    latencyProfile: "medium",
    costProfile: "cheap",
    locality: "hybrid"
  };

  private readonly baseUrl: string;
  private readonly apiKey?: string;
  private readonly defaultHeaders: Record<string, string>;

  constructor(options: OpenAICompatibleAdapterOptions) {
    this.id = options.id ?? "openai-compatible";
    this.baseUrl = options.baseUrl.replace(/\/$/, "");
    this.apiKey = options.apiKey;
    this.defaultHeaders = options.defaultHeaders ?? {};
  }

  async probe() {
    try {
      const response = await fetch(`${this.baseUrl}/models`, {
        method: "GET",
        headers: {
          ...(this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {}),
          ...this.defaultHeaders
        }
      });

      if (!response.ok) {
        return {
          ok: false,
          message: `Provider probe failed with status ${response.status}.`,
          details: {
            baseUrl: this.baseUrl
          }
        };
      }

      const data = (await response.json()) as { data?: Array<{ id?: string }> };

      return {
        ok: true,
        message: "OpenAI-compatible provider is reachable.",
        details: {
          baseUrl: this.baseUrl,
          models: data.data?.map((model) => model.id).filter(Boolean) ?? []
        }
      };
    } catch (error) {
      return {
        ok: false,
        message: error instanceof Error ? error.message : "Provider probe failed.",
        details: {
          baseUrl: this.baseUrl
        }
      };
    }
  }

  async *stream(request: ProviderRequest): AsyncIterable<ProviderStreamEvent> {
    try {
      const response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {}),
          ...this.defaultHeaders
        },
        body: JSON.stringify({
          model: request.model,
          stream: false,
          messages: toOpenAICompatibleMessages(request.messages),
          tools:
            request.allowTools && request.tools && request.tools.length > 0
              ? request.tools.map((tool) => ({
                  type: "function",
                  function: {
                    name: tool.name,
                    description: tool.description,
                    parameters:
                      tool.inputSchema ?? {
                        type: "object",
                        properties: {}
                      }
                  }
                }))
              : undefined,
          tool_choice: request.allowTools ? "auto" : undefined
        })
      });

      const data = (await response.json()) as OpenAICompatibleResponse;

      if (!response.ok) {
        yield {
          type: "error",
          message: data.error?.message ?? `Provider request failed with status ${response.status}.`
        };
        return;
      }

      const message = data.choices?.[0]?.message;
      if (!message) {
        yield {
          type: "error",
          message: "Provider returned no message payload."
        };
        return;
      }

      if (message.tool_calls) {
        for (const toolCall of message.tool_calls) {
          let parsedArguments: Record<string, unknown> = {};

          try {
            parsedArguments = toolCall.function.arguments
              ? (JSON.parse(toolCall.function.arguments) as Record<string, unknown>)
              : {};
          } catch {
            parsedArguments = {
              raw: toolCall.function.arguments
            };
          }

          yield {
            type: "tool_call",
            toolName: toolCall.function.name,
            toolCallId: toolCall.id,
            input: parsedArguments
          };
        }
      }

      if (message.content) {
        yield {
          type: "text_delta",
          text: message.content
        };
      }

      yield {
        type: "completed"
      };
    } catch (error) {
      yield {
        type: "error",
        message: error instanceof Error ? error.message : "OpenAI-compatible adapter failed."
      };
    }
  }
}
