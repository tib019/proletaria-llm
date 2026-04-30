import type { ToolDefinition, ToolExecutionResult, ToolInvocationContext } from "./contracts";
import { evaluateToolPermission } from "@/policy/permissions";

export interface ToolRegistry {
  get(name: string): ToolDefinition;
  list(): ToolDefinition[];
  execute(
    name: string,
    input: Record<string, unknown>,
    context: ToolInvocationContext
  ): Promise<ToolExecutionResult>;
}

export function createToolRegistry(tools: ToolDefinition[]): ToolRegistry {
  const map = new Map(tools.map((tool) => [tool.name, tool]));

  return {
    get(name: string): ToolDefinition {
      const tool = map.get(name);

      if (!tool) {
        throw new Error(`Unknown tool: ${name}`);
      }

      return tool;
    },
    list(): ToolDefinition[] {
      return [...map.values()];
    },
    async execute(
      name: string,
      input: Record<string, unknown>,
      context: ToolInvocationContext
    ): Promise<ToolExecutionResult> {
      const tool = map.get(name);

      if (!tool) {
        return {
          status: "failed",
          content: `Unknown tool: ${name}`,
          errorMessage: `Unknown tool: ${name}`
        };
      }

      const permissionDecision = evaluateToolPermission(tool, context.permissionContext);
      if (permissionDecision.behavior !== "allow") {
        return {
          status: "blocked",
          content:
            permissionDecision.message ??
            `Tool ${name} is blocked pending permission resolution.`,
          errorMessage:
            permissionDecision.message ??
            `Tool ${name} is blocked pending permission resolution.`,
          observations: [permissionDecision.reason ?? "permission_decision"]
        };
      }

      return tool.execute(input, context);
    }
  };
}
