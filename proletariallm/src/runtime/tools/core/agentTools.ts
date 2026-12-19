import type { TodoItem, ToolDefinition } from "@/runtime/tools/contracts";
import { fail, ok, requireString } from "./util";

const STATUS_MARK: Record<TodoItem["status"], string> = { pending: "[ ]", in_progress: "[~]", completed: "[x]" };

export const todoWriteTool: ToolDefinition = {
  name: "todo_write",
  description:
    "Pflegt die Aufgabenliste der Sitzung (ersetzt sie komplett). Für Aufgaben mit 3+ Schritten verwenden; " +
    "immer genau eine Aufgabe in_progress, erledigte sofort auf completed setzen.",
  dangerLevel: "low",
  readOnly: true,
  inputSchema: {
    type: "object",
    properties: {
      todos: {
        type: "array",
        items: {
          type: "object",
          properties: {
            content: { type: "string" },
            status: { type: "string", enum: ["pending", "in_progress", "completed"] },
            activeForm: { type: "string" }
          },
          required: ["content", "status"]
        }
      }
    },
    required: ["todos"]
  },
  async execute(input, context) {
    if (!Array.isArray(input.todos)) return fail("Parameter todos fehlt.");
    const todos = (input.todos as TodoItem[]).filter((t) => t && typeof t.content === "string");
    context.services.todos = todos;
    const rendered = todos.map((t) => `${STATUS_MARK[t.status] ?? "[ ]"} ${t.content}`).join("\n");
    return ok(`Aufgabenliste aktualisiert:\n${rendered || "(leer)"}`);
  }
};

export const taskTool: ToolDefinition = {
  name: "task",
  description:
    "Startet einen Subagenten mit frischem Kontext für eine abgeschlossene Teilaufgabe (Recherche über viele Dateien, " +
    "unabhängige Umsetzung). Er sieht diesen Verlauf nicht: prompt muss alles enthalten. Gibt seinen Abschlussbericht zurück.",
  dangerLevel: "medium",
  inputSchema: {
    type: "object",
    properties: {
      description: { type: "string", description: "3–5 Wörter" },
      prompt: { type: "string" },
      subagent_type: { type: "string", description: "Name eines definierten Agenten (agents/*.md), sonst general-purpose" }
    },
    required: ["description", "prompt"]
  },
  async execute(input, context) {
    const prompt = requireString(input, "prompt");
    if (!prompt) return fail("Parameter prompt fehlt.");
    if (!context.services.runSubagent) return fail("Subagenten sind in diesem Kontext nicht verfügbar.");
    const report = await context.services.runSubagent({
      description: String(input.description ?? "Subagent"),
      prompt,
      subagentType: typeof input.subagent_type === "string" ? input.subagent_type : undefined
    });
    return ok(report || "(Subagent ohne Bericht beendet)");
  }
};

export const askUserTool: ToolDefinition = {
  name: "ask_user",
  description: "Stellt dem Nutzer eine Frage (per Sprache oder Terminal) und wartet auf die Antwort. Nur bei echter Unklarheit.",
  dangerLevel: "low",
  readOnly: true,
  inputSchema: {
    type: "object",
    properties: { question: { type: "string" }, options: { type: "array", items: { type: "string" } } },
    required: ["question"]
  },
  async execute(input, context) {
    const question = requireString(input, "question");
    if (!question) return fail("Parameter question fehlt.");
    if (!context.services.askUser) return fail("Kein Nutzer erreichbar (unbeaufsichtigter Lauf). Selbst entscheiden und Annahme nennen.");
    const options = Array.isArray(input.options) ? (input.options as string[]) : undefined;
    return ok(`Antwort: ${await context.services.askUser(question, options)}`);
  }
};

export const skillTool: ToolDefinition = {
  name: "skill",
  description: "Lädt die Anleitung eines Skills (SKILL.md). Vor einer Aufgabe aufrufen, wenn ein gelisteter Skill passt.",
  dangerLevel: "low",
  readOnly: true,
  inputSchema: { type: "object", properties: { skill: { type: "string" } }, required: ["skill"] },
  async execute(input, context) {
    const name = requireString(input, "skill");
    if (!name) return fail("Parameter skill fehlt.");
    const loaded = await context.services.skills?.load(name);
    if (!loaded) {
      const known = context.services.skills?.list().map((s) => s.name).join(", ") || "keine";
      return fail(`Skill ${name} nicht gefunden. Verfügbar: ${known}`);
    }
    return ok(`Basisverzeichnis: ${loaded.summary.path}\n\n${loaded.body}`);
  }
};
