import {
  createAssistantTextMessage,
  createToolCallMessage,
  createToolResultMessage,
  createUserTextMessage
} from "@/shared/messages";
import { appendSessionMessage, compactSessionState } from "@/state/session";
import type { AgentExecutionContext, AgentTurnInput, AgentTurnResult } from "./types";
import { createToolInvocationContext } from "@/runtime/tools";
import { buildProviderRequest } from "./contextWindow";

export async function runQueryLoop(
  context: AgentExecutionContext,
  input: AgentTurnInput
): Promise<AgentTurnResult> {
  const sessionId = context.sessionStore.getState().id;
  context.sessionStore.updateState((session) => compactSessionState(session));

  context.sessionStore.updateState((session) =>
    appendSessionMessage(
      session,
      createUserTextMessage(sessionId, input.prompt, {
        source: "user",
        visibility: "normal"
      })
    )
  );

  let assistantText = "";
  const maxPasses = 3;

  for (let pass = 0; pass < maxPasses; pass += 1) {
    const request = buildProviderRequest(context, input);
    let sawToolCall = false;

    for await (const event of context.provider.stream(request)) {
      if (event.type === "text_delta") {
        assistantText += event.text;
        continue;
      }

      if (event.type === "tool_call") {
        sawToolCall = true;
        context.sessionStore.updateState((session) =>
          appendSessionMessage(
            session,
            createToolCallMessage(sessionId, event.toolName, event.toolCallId, event.input, {
              source: "tool",
              visibility: "normal"
            })
          )
        );

        const toolContext = createToolInvocationContext(
          context.runtimeContext.cwd,
          sessionId,
          context.appStore.getState().config.permissionMode,
          context.appStore.getState().permissionContext
        );
        const result = await context.toolRegistry.execute(event.toolName, event.input, toolContext);

        context.sessionStore.updateState((session) =>
          appendSessionMessage(
            session,
            createToolResultMessage(
              sessionId,
              event.toolName,
              event.toolCallId,
              result.content,
              result.status !== "completed",
              {
                source: "tool",
                visibility: "normal"
              }
            )
          )
        );
        continue;
      }

      if (event.type === "error") {
        context.sessionStore.updateState((session) =>
          appendSessionMessage(
            session,
            createToolResultMessage(
              sessionId,
              "provider_error",
              crypto.randomUUID(),
              event.message,
              true,
              {
                source: "tool",
                visibility: "normal"
              }
            )
          )
        );
        throw new Error(event.message);
      }
    }

    if (!sawToolCall) {
      break;
    }
  }

  context.sessionStore.updateState((session) =>
    compactSessionState(
      appendSessionMessage(
        session,
        createAssistantTextMessage(sessionId, assistantText, {
          source: "assistant",
          visibility: "normal"
        })
      )
    )
  );

  return {
    assistantText
  };
}
