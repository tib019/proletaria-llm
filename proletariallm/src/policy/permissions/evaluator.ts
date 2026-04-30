import type {
  PermissionBehavior,
  PermissionContext,
  PermissionDecision,
  PermissionRule
} from "@/shared/types";
import type { ToolDefinition } from "@/runtime/tools";

function findMatchingRule(
  toolName: string,
  rules: PermissionRule[]
): PermissionRule | undefined {
  return rules.find((rule) => {
    const candidate = rule.ruleValue.toolName;
    return candidate === "*" || candidate === toolName;
  });
}

function decisionFromRule(rule: PermissionRule, toolName: string): PermissionDecision {
  return {
    behavior: rule.ruleBehavior,
    reason: `rule:${rule.source}`,
    message: `Permission ${rule.ruleBehavior} for tool ${toolName} by ${rule.source}.`
  };
}

function defaultBehaviorForMode(
  mode: PermissionContext["mode"],
  dangerLevel: ToolDefinition["dangerLevel"]
): PermissionBehavior {
  if (mode === "bypassPermissions") {
    return "allow";
  }

  if (mode === "dontAsk") {
    return dangerLevel === "high" ? "deny" : "allow";
  }

  if (mode === "acceptEdits") {
    return dangerLevel === "high" ? "ask" : "allow";
  }

  if (mode === "plan") {
    return "ask";
  }

  if (dangerLevel === "low") {
    return "allow";
  }

  return "ask";
}

export function evaluateToolPermission(
  tool: ToolDefinition,
  permissionContext: PermissionContext
): PermissionDecision {
  const toolName = tool.name;

  const denyRule = findMatchingRule(toolName, permissionContext.alwaysDenyRules);
  if (denyRule) {
    return decisionFromRule(denyRule, toolName);
  }

  const allowRule = findMatchingRule(toolName, permissionContext.alwaysAllowRules);
  if (allowRule) {
    return decisionFromRule(allowRule, toolName);
  }

  const askRule = findMatchingRule(toolName, permissionContext.alwaysAskRules);
  if (askRule) {
    return decisionFromRule(askRule, toolName);
  }

  const behavior = defaultBehaviorForMode(permissionContext.mode, tool.dangerLevel);
  return {
    behavior,
    reason: `mode:${permissionContext.mode}`,
    message: `Permission ${behavior} for ${toolName} in mode ${permissionContext.mode}.`
  };
}
