import { homedir } from "node:os";
import { resolve } from "node:path";
import type { PermissionRule, PermissionRuleValue } from "@/shared/types";
import { globToRegExp } from "@/runtime/tools/core/util";

/** Parst Claude-Code-Regeln: "bash", "bash(git push:*)", "edit(/etc/**)", "web_fetch(domain:github.com)", "mcp__desktop". */
export function parseRuleString(rule: string): PermissionRuleValue {
  const match = /^([^()]+)\((.*)\)$/.exec(rule.trim());
  if (!match) return { toolName: normalizeToolName(rule.trim()) };
  return { toolName: normalizeToolName(match[1].trim()), ruleContent: match[2].trim() };
}

/** Claude-Code-Namen (Bash, Read, Edit, …) auf die eigenen Namen abbilden, damit vorhandene Settings mitlaufen. */
const CLAUDE_NAMES: Record<string, string> = {
  Bash: "bash", BashOutput: "bash_output", KillShell: "kill_shell", Read: "read", Write: "write", Edit: "edit",
  MultiEdit: "multi_edit", NotebookEdit: "notebook_edit", Glob: "glob", Grep: "grep", LS: "ls",
  WebFetch: "web_fetch", WebSearch: "web_search", TodoWrite: "todo_write", Task: "task", Skill: "skill",
  AskUserQuestion: "ask_user",
  // Altnamen der ersten Runtime-Version
  read_file: "read", search_files: "grep", shell: "bash"
};

export function normalizeToolName(name: string): string {
  return CLAUDE_NAMES[name] ?? name;
}

/** Teilt zusammengesetzte Shell-Befehle an &&, ||, ;, | und Zeilenumbrüchen. */
export function splitShellCommand(command: string): string[] {
  return command
    .split(/&&|\|\||;|\||\n/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function matchBash(content: string, command: string, mode: "any" | "all"): boolean {
  const parts = splitShellCommand(command);
  const test = (part: string) => {
    if (content.endsWith(":*")) {
      const prefix = content.slice(0, -2).trim();
      return part === prefix || part.startsWith(`${prefix} `);
    }
    if (content.includes("*")) return globToRegExp(content.replace(/\//g, "\u0000")).test(part.replace(/\//g, "\u0000"));
    return part === content;
  };
  return mode === "all" ? parts.length > 0 && parts.every(test) : parts.some(test);
}

function expandPathPattern(pattern: string, cwd: string): string {
  if (pattern.startsWith("~/")) return resolve(homedir(), pattern.slice(2));
  if (pattern.startsWith("//")) return pattern.slice(1);
  if (pattern.startsWith("/")) return pattern;
  return `${resolve(cwd)}/${pattern}`;
}

const PATH_TOOLS = new Set(["read", "write", "edit", "multi_edit", "notebook_edit", "glob", "grep", "ls"]);

export function ruleMatches(
  rule: PermissionRule,
  toolName: string,
  target: string | undefined,
  cwd: string,
  behavior: "allow" | "deny" | "ask"
): boolean {
  const ruleTool = rule.ruleValue.toolName;
  const nameMatches =
    ruleTool === "*" ||
    ruleTool === toolName ||
    (ruleTool.startsWith("mcp__") && toolName.startsWith(`${ruleTool}__`));
  if (!nameMatches) return false;

  const content = rule.ruleValue.ruleContent;
  if (content === undefined || content === "" || content === "*") return true;
  if (target === undefined) return false;

  if (toolName === "bash") return matchBash(content, target, behavior === "allow" ? "all" : "any");
  if (toolName === "web_fetch" && content.startsWith("domain:")) {
    const domain = content.slice(7);
    return target === domain || target.endsWith(`.${domain}`);
  }
  if (PATH_TOOLS.has(toolName)) return globToRegExp(expandPathPattern(content, cwd)).test(target);
  return content === target;
}

export function rulesFromStrings(
  rules: string[] | undefined,
  behavior: PermissionRule["ruleBehavior"],
  source: PermissionRule["source"]
): PermissionRule[] {
  return (rules ?? []).map((r) => ({ source, ruleBehavior: behavior, ruleValue: parseRuleString(r) }));
}
