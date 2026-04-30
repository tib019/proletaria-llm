import type { PermissionContext, PermissionMode } from "@/shared/types";
import { createPermissionContext } from "@/policy/permissions";
import type { ToolInvocationContext } from "./contracts";

export function createToolInvocationContext(
  cwd: string,
  sessionId: string,
  permissionMode: PermissionMode,
  permissionContext?: PermissionContext
): ToolInvocationContext {
  return {
    cwd,
    sessionId,
    permissionContext:
      permissionContext ??
      createPermissionContext({
        mode: permissionMode
      })
  };
}
