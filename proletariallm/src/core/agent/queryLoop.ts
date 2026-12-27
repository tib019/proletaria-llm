import {
  createAssistantTurnMessage,
  createToolResultMessage,
  createUserMessage,
  createUserTextMessage
} from "@/shared/messages";
import { join } from "node:path";
import { createImageStore, imageTokens, type NormalizedImage } from "@/core/images";
import { prepareImages, selectImages } from "@/core/images/select";
import type { ImagePart } from "@/shared/types";
import { appendSessionMessage, compactSessionState, historyChars, needsCompaction, rejectImages } from "@/state/session";
import type { AgentExecutionContext, AgentTurnInput, AgentTurnResult } from "./types";
import { createToolInvocationContext, createToolServices } from "@/runtime/tools";
import { buildProviderRequest } from "./contextWindow";
import { CHARS_PER_TOKEN, fixedRequestChars, historyBudgetChars, maxImageTokens, measuredCharsPerToken } from "./contextBudget";

const DEFAULT_MAX_TURNS = 100;
const MAX_STOP_HOOK_RETRIES = 3;
const MAX_LENGTH_RETRIES = 3;
const MAX_CONNECTION_RETRIES = 2;
/** So viele Runden ohne Dateiänderung, dann kommt der Hinweis; kleine Modelle erkunden sonst weiter, obwohl die Antwort längst feststeht */
const LOOKUP_ROUNDS = 3;
const WORK_TOOLS = new Set(["write", "edit", "multi_edit", "notebook_edit", "export_document", "task", "run_plan", "todo_write"]);
const STOPPED = "[Vom Nutzer angehalten]";
/** Verbindung weg oder Server kurz nicht da; ein neuer Versuch lohnt sich. */
const CONNECTION_ERROR = /timed? ?out|ECONNREFUSED|ECONNRESET|socket|unable to connect|connection (closed|refused|reset)|status 50[234]/i;

const sumTokens = (images: Array<{ width: number; height: number }>) => images.reduce((n, image) => n + imageTokens(image), 0);

function reminder(lines: string[]): string {
  return lines.length ? `\n\n<system-reminder>\n${lines.join("\n")}\n</system-reminder>` : "";
}

/**
 * Agent-Loop wie Claude Code: Modell antwortet → Tool-Aufrufe ausführen → Ergebnisse zurück → weiter,
 * bis das Modell ohne Tool-Aufruf antwortet (und kein Stop-Hook widerspricht).
 */
export async function runQueryLoop(
  context: AgentExecutionContext,
  input: AgentTurnInput
): Promise<AgentTurnResult> {
  const sessionId = context.sessionStore.getState().id;
  const cwd = context.runtimeContext.cwd;
  const services = context.services ?? createToolServices();
  const hooks = context.hooks;
  const maxTurns = context.maxTurns ?? DEFAULT_MAX_TURNS;

  // UserPromptSubmit
  const submit = hooks ? await hooks.run("UserPromptSubmit", { session_id: sessionId, cwd, prompt: input.prompt }) : undefined;
  if (submit?.block) {
    return { assistantText: `Prompt durch Hook blockiert: ${submit.reason ?? ""}`.trim(), passes: 0, stoppedBy: "hook" };
  }

  // Budget aus dem echten Kontextfenster: System-Prompt und Tool-Schemas gehen von jedem Aufruf ab.
  const fixedChars = fixedRequestChars(buildProviderRequest(context, input));
  const imageStore = context.images ?? createImageStore(join(cwd, ".proletaria", "images"));
  const imageLimit = maxImageTokens(context.contextTokens, Math.ceil(fixedChars / (services.charsPerToken ?? CHARS_PER_TOKEN)));
  // Bilder zählen in Token und kommen mitten im Lauf dazu: das Budget immer dort rechnen, wo es gilt
  const currentBudget = (coming = 0) => historyBudgetChars(fixedChars, {
    contextTokens: context.contextTokens,
    charsPerToken: services.charsPerToken,
    imageTokens: Math.min(imageLimit, coming + sumTokens(selectImages(context.sessionStore.getState().messages, imageLimit)))
  });
  const attached = sumTokens(input.images ?? []);
  let budget = currentBudget(attached);
  if (needsCompaction(context.sessionStore.getState(), budget) && hooks) {
    await hooks.run("PreCompact", { session_id: sessionId, cwd, source: "auto" }, "auto");
  }
  context.sessionStore.updateState((session) => compactSessionState(session, budget));

  context.sessionStore.updateState((session) =>
    appendSessionMessage(
      session,
      createUserMessage(sessionId, input.prompt + reminder(submit?.additionalContext ?? []), input.images ?? [], {
        source: "user",
        visibility: "normal"
      })
    )
  );
  const wanted = input.images?.length ?? 0;
  const fitting = Math.min(wanted, selectImages(context.sessionStore.getState().messages, imageLimit).length);
  if (fitting < wanted) context.events?.onNotice?.(`[Nur ${fitting} von ${wanted} Bildern passen ins Kontextfenster des Modells, die übrigen sieht es nicht.]`);

  let lastText = "";
  let stopRetries = 0;
  let lengthRetries = 0;
  let connectionRetries = 0;
  let lookups = 0;
  let passes = 0;
  /** Fehler einer Anfrage mit Bildern, die gerade ohne sie wiederholt wird */
  let withoutImages: { ids: string[]; error: string } | undefined;
  const stopped = () => services.signal?.aborted === true;

  for (; passes < maxTurns; passes += 1) {
    if (stopped()) return { assistantText: lastText, passes, stoppedBy: "aborted" };
    // Auch mitten im Lauf kompaktieren: Viele Tool-Ergebnisse sprengen sonst das Fenster,
    // bevor der Nutzer die nächste Eingabe macht.
    budget = currentBudget();
    if (passes > 0 && needsCompaction(context.sessionStore.getState(), budget)) {
      if (hooks) await hooks.run("PreCompact", { session_id: sessionId, cwd, source: "auto" }, "auto");
      context.sessionStore.updateState((session) => compactSessionState(session, budget));
    }
    const request = buildProviderRequest(context, input);
    request.signal = services.signal;
    const { messages } = withoutImages ? rejectImages({ ...context.sessionStore.getState(), messages: request.messages }, withoutImages.ids) : request;
    request.messages = await prepareImages(messages, imageStore, imageLimit);
    const sentImages = request.messages.flatMap((m) => m.parts).filter((part): part is ImagePart => part.type === "image");
    if (sentImages.length && context.visionModel) request.model = context.visionModel;
    // Nach einem Abbruch am Token-Limit ohne Denken weiter, sonst verbraucht es das Budget gleich wieder.
    if (lengthRetries > 0) request.reasoning = "off";
    let text = "";
    let finishReason: string | undefined;
    let promptTokens: number | undefined;
    let connectionLost: string | undefined;
    let retry = false;
    const toolCalls: Array<{ toolName: string; toolCallId: string; input: Record<string, unknown> }> = [];

    for await (const event of context.provider.stream(request)) {
      if (stopped()) break;
      if (event.type === "text_delta") {
        text += event.text;
        context.events?.onText?.(event.text);
      } else if (event.type === "reasoning_delta") {
        context.events?.onReasoning?.(event.text);
      } else if (event.type === "tool_progress") {
        context.events?.onToolProgress?.({ toolName: event.toolName, path: event.path, chars: event.chars });
      } else if (event.type === "tool_call") {
        toolCalls.push({ toolName: event.toolName, toolCallId: event.toolCallId, input: event.input });
      } else if (event.type === "completed") {
        finishReason = event.finishReason;
        promptTokens = event.promptTokens;
      } else if (event.type === "error" && CONNECTION_ERROR.test(event.message) && connectionRetries < MAX_CONNECTION_RETRIES) {
        connectionLost = event.message;
        break;
      } else if (event.type === "error" && sentImages.length && !withoutImages && !CONNECTION_ERROR.test(event.message)) {
        // Lag es an den Bildern? Das zeigt nur ein Versuch ohne sie; der Fehlertext verrät es nicht zuverlässig
        // Alle, nicht nur die gesendeten: Sonst rücken ältere nach
        const all = context.sessionStore.getState().messages.flatMap((m) => m.parts).flatMap((part) => (part.type === "image" && !part.rejected ? [part.id] : []));
        withoutImages = { ids: all, error: event.message };
        retry = true;
        break;
      } else if (event.type === "error") {
        const reason = withoutImages?.error ?? event.message;
        context.sessionStore.updateState((s) =>
          appendSessionMessage(s, createAssistantTurnMessage(sessionId, `[Provider-Fehler] ${reason}`, [], { source: "assistant", visibility: "hidden_from_model" }))
        );
        throw new Error(reason);
      }
    }

    if (stopped()) {
      if (text.trim()) {
        context.sessionStore.updateState((s) =>
          appendSessionMessage(s, createAssistantTurnMessage(sessionId, text, [], { source: "assistant", visibility: "normal" }))
        );
        lastText = text;
      }
      return { assistantText: lastText, passes: passes + 1, stoppedBy: "aborted" };
    }

    if (connectionLost) {
      connectionRetries += 1;
      context.events?.onNotice?.(`[Verbindung zum Modell verloren: ${connectionLost} Neuer Versuch ${connectionRetries}/${MAX_CONNECTION_RETRIES}]`);
      await new Promise((r) => setTimeout(r, context.retryDelayMs ?? 5000));
      continue;
    }
    connectionRetries = 0;
    if (retry) continue;
    if (withoutImages) {
      const { ids, error } = withoutImages;
      withoutImages = undefined;
      context.sessionStore.updateState((s) => rejectImages(s, ids));
      context.events?.onNotice?.(`[Der Modellserver nimmt ${ids.length === 1 ? "das Bild" : "die Bilder"} nicht an, weiter ohne: ${error}]`);
    }

    if (promptTokens) services.promptTokens = promptTokens;
    const digestChars = context.sessionStore.getState().context.historyDigest?.length ?? 0;
    const measured = measuredCharsPerToken(fixedChars + digestChars + historyChars(context.sessionStore.getState()), promptTokens && promptTokens - sumTokens(sentImages));
    if (measured) services.charsPerToken = measured;
    // Ohne Messwert (Abbruch durch den Server) vorsichtiger rechnen, damit der nächste Versuch wirklich Platz hat
    else if (finishReason === "length") services.charsPerToken = Math.max(1, (services.charsPerToken ?? CHARS_PER_TOKEN) * 0.75);

    if (text.trim() || toolCalls.length > 0) {
      context.sessionStore.updateState((s) =>
        appendSessionMessage(s, createAssistantTurnMessage(sessionId, text, toolCalls, { source: "assistant", visibility: "normal" }))
      );
    }
    if (text.trim()) lastText = text;

    if (finishReason === "length" && toolCalls.length === 0) {
      if (lengthRetries >= MAX_LENGTH_RETRIES) {
        const notice = `[Abbruch: ${lengthRetries + 1}-mal in Folge am Token-Limit. Aufgabe kleiner schneiden oder contextTokens erhöhen.]`;
        context.events?.onNotice?.(notice);
        return { assistantText: [lastText, notice].filter(Boolean).join("\n\n"), passes: passes + 1, stoppedBy: "length" };
      }
      lengthRetries += 1;
      context.events?.onNotice?.("[Token-Limit erreicht, arbeite in kleineren Schritten weiter]");
      context.sessionStore.updateState((s) =>
        appendSessionMessage(s, createUserTextMessage(sessionId, reminder([
          "Deine letzte Antwort wurde am Token-Limit abgeschnitten; ein unvollständiger Tool-Aufruf wurde nicht ausgeführt.",
          "Mach genau dort weiter, ohne Wiederholung. Arbeite direkt mit Werkzeugen und in kleineren Schritten: große Dateien aufteilen oder erst anlegen und dann mit edit ergänzen."
        ]).trim(), { source: "system", visibility: "normal" }))
      );
      continue;
    }
    if (toolCalls.length > 0) lengthRetries = 0;

    if (toolCalls.length === 0) {
      const eventName = context.isSubagent ? "SubagentStop" : "Stop";
      const stop = hooks
        ? await hooks.run(eventName, { session_id: sessionId, cwd, stop_hook_active: stopRetries > 0 })
        : undefined;
      if (stop?.block && !stop.stop && stopRetries < MAX_STOP_HOOK_RETRIES) {
        stopRetries += 1;
        context.sessionStore.updateState((s) =>
          appendSessionMessage(s, createUserTextMessage(sessionId, reminder([`Stop-Hook: ${stop.reason ?? "weiterarbeiten"}`]).trim(), { source: "system", visibility: "normal" }))
        );
        continue;
      }
      return { assistantText: lastText, passes: passes + 1, stoppedBy: stop?.stop ? "hook" : "end" };
    }

    lookups = toolCalls.some((call) => WORK_TOOLS.has(call.toolName)) ? 0 : lookups + 1;
    const nudge = !context.isSubagent && lookups > 0 && lookups % LOOKUP_ROUNDS === 0
      ? reminder([`Seit ${lookups} Runden wurde keine Datei geändert. Auftrag des Nutzers: „${input.prompt.slice(0, 300)}“. War das eine Frage und lässt sie sich jetzt beantworten, antworte sofort ohne weitere Aufrufe. Ist der Auftrag noch nicht erledigt, arbeite gezielt daran weiter.`])
      : "";
    const shown: Array<{ image: NormalizedImage; name: string }> = [];
    for (const call of toolCalls) {
      // Jeder gespeicherte Aufruf braucht ein Ergebnis, sonst lehnen Server die nächste Anfrage ab
      if (stopped()) {
        context.sessionStore.updateState((s) =>
          appendSessionMessage(s, createToolResultMessage(sessionId, call.toolName, call.toolCallId, STOPPED, true, { source: "tool", visibility: "normal" }))
        );
        continue;
      }
      context.events?.onToolStart?.(call.toolName, call.input);
      const toolContext = createToolInvocationContext(
        cwd,
        sessionId,
        context.appStore.getState().config.permissionMode,
        context.appStore.getState().permissionContext,
        services
      );
      const result = await context.toolRegistry.execute(call.toolName, call.input, toolContext);
      context.events?.onToolEnd?.(call.toolName, result);
      if (result.status === "completed") shown.push(...(result.images ?? []));
      context.sessionStore.updateState((s) =>
        appendSessionMessage(
          s,
          createToolResultMessage(sessionId, call.toolName, call.toolCallId, result.content + (call === toolCalls.at(-1) ? nudge : ""), result.status !== "completed", {
            source: "tool",
            visibility: "normal"
          })
        )
      );
    }
    // Erst nach allen Ergebnissen: Server verlangen, dass sie direkt auf den Aufruf folgen
    if (shown.length) {
      const refs = await Promise.all(shown.map(({ image, name }) => imageStore.save(image, name)));
      context.sessionStore.updateState((s) =>
        appendSessionMessage(s, createUserMessage(sessionId, `[Bilder aus read: ${refs.map((r) => r.name).join(", ")}]`, refs, { source: "tool", visibility: "normal" }))
      );
    }
    if (stopped()) return { assistantText: lastText, passes: passes + 1, stoppedBy: "aborted" };
  }

  return { assistantText: lastText || `[Abbruch nach ${maxTurns} Durchläufen]`, passes, stoppedBy: "max_turns" };
}
