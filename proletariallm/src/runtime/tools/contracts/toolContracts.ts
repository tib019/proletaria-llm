import type { PermissionContext } from "@/shared/types";

export type ToolName = string;

export type ToolDangerLevel = "low" | "medium" | "high";

export type ToolExecutionStatus = "completed" | "failed" | "blocked";

export interface ToolExecutionResult<TData = unknown> {
  status: ToolExecutionStatus;
  content: string;
  structuredData?: TData;
  artifacts?: string[];
  errorMessage?: string;
  observations?: string[];
}

export interface ToolInvocationContext {
  cwd: string;
  sessionId: string;
  permissionContext: PermissionContext;
}

export interface ToolDefinition<TInput = Record<string, unknown>, TOutput = unknown> {
  name: ToolName;
  description: string;
  dangerLevel: ToolDangerLevel;
  inputSchema?: Record<string, unknown>;
  execute: (
    input: TInput,
    context: ToolInvocationContext
  ) => Promise<ToolExecutionResult<TOutput>>;
}

