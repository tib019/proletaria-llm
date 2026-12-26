import { spawn, type ChildProcess } from "node:child_process";
import type { ToolDefinition } from "@/runtime/tools/contracts";
import { inApp } from "@/runtime/tools/core/util";

/** .mcp.json / settings.mcpServers – Format wie Claude Code. Unterstützt stdio (Standard) und http (Streamable HTTP). */
export interface McpServerConfig {
  type?: "stdio" | "http";
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
}

interface McpTool { name: string; description?: string; inputSchema?: Record<string, unknown> }
interface McpCallResult { content?: Array<{ type: string; text?: string; data?: string; mimeType?: string }>; isError?: boolean }

const PROTOCOL_VERSION = "2025-06-18";

abstract class McpTransport {
  /** false, sobald keine Antwort mehr kommen kann */
  get alive(): boolean { return true; }
  abstract request(method: string, params?: unknown, timeoutMs?: number): Promise<unknown>;
  abstract notify(method: string, params?: unknown): void;
  abstract close(): void;
}

class StdioTransport extends McpTransport {
  private child: ChildProcess;
  private nextId = 1;
  private buffer = "";
  private ended?: Error;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

  constructor(config: McpServerConfig, cwd: string) {
    super();
    this.child = spawn(config.command!, config.args ?? [], {
      cwd,
      env: { ...process.env, ...(config.env ?? {}) },
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: inApp()
    });
    // Sonst zerreißt ein Umlaut, der auf zwei Blöcke fällt
    this.child.stdout!.setEncoding("utf8");
    this.child.stdout!.on("data", (chunk: string) => this.onData(chunk));
    this.child.stdin!.on("error", () => {});
    this.child.stderr!.on("data", () => { /* Server-Logs ignorieren */ });
    this.child.on("exit", () => this.end(new Error("MCP-Server beendet")));
    this.child.on("error", (e) => this.end(e));
  }

  get alive() { return !this.ended; }

  private end(error: Error) {
    this.ended ??= error;
    for (const p of this.pending.values()) p.reject(error);
    this.pending.clear();
  }

  private onData(text: string) {
    this.buffer += text;
    let newline: number;
    while ((newline = this.buffer.indexOf("\n")) >= 0) {
      const line = this.buffer.slice(0, newline).trim();
      this.buffer = this.buffer.slice(newline + 1);
      if (!line) continue;
      try {
        const msg = JSON.parse(line) as { id?: number; result?: unknown; error?: { message: string } };
        if (typeof msg.id === "number" && this.pending.has(msg.id)) {
          const p = this.pending.get(msg.id)!;
          this.pending.delete(msg.id);
          if (msg.error) p.reject(new Error(msg.error.message));
          else p.resolve(msg.result);
        }
      } catch { /* keine JSON-RPC-Zeile */ }
    }
  }

  request(method: string, params?: unknown, timeoutMs = 60_000): Promise<unknown> {
    if (this.ended) return Promise.reject(this.ended);
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`MCP ${method}: Timeout`)); }, timeoutMs);
      this.pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); }
      });
      this.child.stdin!.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
  }

  notify(method: string, params?: unknown) {
    this.child.stdin!.write(`${JSON.stringify({ jsonrpc: "2.0", method, params })}\n`);
  }

  close() { this.child.kill(); }
}

class HttpTransport extends McpTransport {
  private nextId = 1;
  private sessionId?: string;
  constructor(private readonly config: McpServerConfig) { super(); }

  private async post(body: unknown, timeoutMs: number): Promise<unknown> {
    const response = await fetch(this.config.url!, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...(this.sessionId ? { "mcp-session-id": this.sessionId } : {}),
        ...(this.config.headers ?? {})
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs)
    });
    const sid = response.headers.get("mcp-session-id");
    if (sid) this.sessionId = sid;
    const text = await response.text();
    if (!text) return undefined;
    const jsonText = response.headers.get("content-type")?.includes("event-stream")
      ? text.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).pop() ?? "{}"
      : text;
    const msg = JSON.parse(jsonText) as { result?: unknown; error?: { message: string } };
    if (msg.error) throw new Error(msg.error.message);
    return msg.result;
  }

  request(method: string, params?: unknown, timeoutMs = 60_000) {
    return this.post({ jsonrpc: "2.0", id: this.nextId++, method, params }, timeoutMs);
  }
  notify(method: string, params?: unknown) { void this.post({ jsonrpc: "2.0", method, params }, 10_000).catch(() => {}); }
  close() {}
}

export class McpClient {
  private transport?: McpTransport;
  tools: McpTool[] = [];
  error?: string;
  private readonly copies = new Set<McpClient>();
  private original?: McpClient;

  constructor(readonly name: string, private readonly config: McpServerConfig, private readonly cwd: string) {}

  async connect(): Promise<void> {
    try {
      this.transport = this.config.type === "http" || (this.config.url && !this.config.command)
        ? new HttpTransport(this.config)
        : new StdioTransport(this.config, this.cwd);
      await this.transport.request("initialize", {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: "proletariallm", version: "0.1.0" }
      }, 30_000);
      this.transport.notify("notifications/initialized");
      const list = (await this.transport.request("tools/list", {}, 30_000)) as { tools?: McpTool[] };
      this.tools = list.tools ?? [];
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e);
      this.transport?.close();
      this.transport = undefined;
    }
  }

  get alive(): boolean { return this.transport?.alive ?? false; }

  async call(tool: string, args: Record<string, unknown>): Promise<McpCallResult> {
    if (!this.transport) throw new Error(`MCP-Server ${this.name} nicht verbunden: ${this.error ?? "unbekannt"}`);
    return (await this.transport.request("tools/call", { name: tool, arguments: args }, 600_000)) as McpCallResult;
  }

  /** Gleicher Server in einem eigenen Prozess, etwa für lange Aufrufe. Endet spätestens mit dem Original. */
  clone(): McpClient {
    const copy = new McpClient(this.name, this.config, this.cwd);
    copy.original = this;
    this.copies.add(copy);
    return copy;
  }

  close() {
    this.transport?.close();
    this.transport = undefined;
    for (const copy of this.copies) copy.close();
    this.original?.copies.delete(this);
  }

  toToolDefinitions(): ToolDefinition[] {
    return this.tools.map((tool) => ({
      name: `mcp__${this.name}__${tool.name}`,
      description: tool.description ?? `${tool.name} (MCP ${this.name})`,
      dangerLevel: "medium",
      inputSchema: tool.inputSchema ?? { type: "object", properties: {} },
      execute: async (input) => {
        try {
          const result = await this.call(tool.name, input);
          const text = (result.content ?? [])
            .map((c) => (c.type === "text" ? c.text ?? "" : `[${c.type}${c.mimeType ? ` ${c.mimeType}` : ""}]`))
            .join("\n");
          return { status: result.isError ? "failed" : "completed", content: text || "(leer)" };
        } catch (e) {
          const message = e instanceof Error ? e.message : String(e);
          return { status: "failed", content: message, errorMessage: message };
        }
      }
    }));
  }
}

export async function connectMcpServers(servers: Record<string, McpServerConfig>, cwd: string): Promise<McpClient[]> {
  const clients = Object.entries(servers).map(([name, config]) => new McpClient(name, config, cwd));
  await Promise.all(clients.map((c) => c.connect()));
  return clients;
}
