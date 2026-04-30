import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { ToolDefinition } from "@/runtime/tools/contracts";

const execFileAsync = promisify(execFile);

export const shellTool: ToolDefinition<{ command?: string }> = {
  name: "shell",
  description: "Runs a PowerShell command in the current working directory.",
  dangerLevel: "high",
  inputSchema: {
    type: "object",
    properties: {
      command: { type: "string" }
    },
    required: ["command"]
  },
  async execute(input, context) {
    const command = input.command?.trim();

    if (!command) {
      return {
        status: "failed",
        content: "Missing command input.",
        errorMessage: "Missing command input."
      };
    }

    try {
      const { stdout, stderr } = await execFileAsync(
        "powershell",
        ["-NoProfile", "-Command", command],
        {
          cwd: context.cwd,
          windowsHide: true,
          maxBuffer: 1024 * 1024
        }
      );

      const output = [stdout, stderr].filter(Boolean).join("\n").trim() || "Command completed.";

      return {
        status: "completed",
        content: output,
        observations: [`Command ran in ${context.cwd}`]
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Shell command failed.";

      return {
        status: "failed",
        content: message,
        errorMessage: message
      };
    }
  }
};
