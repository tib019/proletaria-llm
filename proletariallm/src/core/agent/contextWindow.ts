import type { ProviderRequest } from "@/provider/core/contracts";
import { createSystemTextMessage } from "@/shared/messages";
import type { RuntimeMessage } from "@/shared/types";
import type { AgentExecutionContext, AgentTurnInput } from "./types";

function filterModelVisibleMessages(messages: RuntimeMessage[]): RuntimeMessage[] {
  return messages.filter((message) => message.metadata?.visibility !== "hidden_from_model");
}

export function buildProviderRequest(
  context: AgentExecutionContext,
  input: AgentTurnInput
): ProviderRequest {
  const session = context.sessionStore.getState();
  const messages = filterModelVisibleMessages(session.messages);

  const historySummary = session.context.historyDigest
    ? [
        createSystemTextMessage(session.id, session.context.historyDigest, {
          source: "summary",
          visibility: "normal"
        }),
        ...messages
      ]
    : messages;

  return {
    model: context.appStore.getState().config.model,
    messages: historySummary,
    systemPrompt: input.systemPrompt,
    allowTools: true,
    tools: context.toolRegistry.list().map((tool) => ({
      name: tool.name,
      description: tool.description,
      inputSchema: tool.inputSchema
    }))
  };
}
