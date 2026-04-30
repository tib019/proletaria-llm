import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { ToolDefinition } from "@/runtime/tools/contracts";

const MAX_CHARS = 12000;

export const readFileTool: ToolDefinition<{ path?: string }> = {
  name: "read_file",
  description: "Reads a UTF-8 text file from the current working directory.",
  dangerLevel: "low",
  inputSchema: {
    type: "object",
    properties: {
      path: { type: "string" }
    },
    required: ["path"]
  },
  async execute(input, context) {
    const relativePath = input.path?.trim();

    if (!relativePath) {
      return {
        status: "failed",
        content: "Missing path input.",
        errorMessage: "Missing path input."
      };
    }

    const absolutePath = resolve(context.cwd, relativePath);

    try {
      const content = await readFile(absolutePath, "utf8");
      const truncated = content.length > MAX_CHARS;
      const preview = truncated ? `${content.slice(0, MAX_CHARS)}\n...[truncated]` : content;

      return {
        status: "completed",
        content: preview,
        artifacts: [absolutePath],
        observations: [truncated ? "File content was truncated for the first runtime pass." : "File read completed."]
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "File read failed.";

      return {
        status: "failed",
        content: message,
        errorMessage: message
      };
    }
  }
};
