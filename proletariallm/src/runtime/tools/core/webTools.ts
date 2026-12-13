import type { ToolDefinition } from "@/runtime/tools/contracts";
import { fail, ok, requireString, truncate } from "./util";

const MAX_FETCH_CHARS = 60_000;

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg|head)[\s\S]*?<\/\1>/gi, "")
    .replace(/<\/(p|div|h[1-6]|li|tr|section|article|header|footer|pre|blockquote)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<h([1-6])[^>]*>/gi, (_m, n) => `\n${"#".repeat(Number(n))} `)
    .replace(/<li[^>]*>/gi, "\n- ")
    .replace(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, "$2 ($1)")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n\s*\n+/g, "\n\n")
    .trim();
}

export const webFetchTool: ToolDefinition = {
  name: "web_fetch",
  description: "Lädt eine URL und gibt den Inhalt als Text zurück (HTML wird in lesbaren Text umgewandelt). prompt beschreibt, was gesucht wird.",
  dangerLevel: "low",
  readOnly: true,
  inputSchema: {
    type: "object",
    properties: { url: { type: "string" }, prompt: { type: "string" } },
    required: ["url"]
  },
  permissionTarget: (input) => {
    try { return new URL(String(input.url)).hostname; } catch { return undefined; }
  },
  async execute(input) {
    const url = requireString(input, "url");
    if (!url) return fail("Parameter url fehlt.");
    try {
      const response = await fetch(url, {
        headers: { "user-agent": "Mozilla/5.0 (X11; Linux x86_64) ProletariaLLM/0.1" },
        redirect: "follow",
        signal: AbortSignal.timeout(30_000)
      });
      const type = response.headers.get("content-type") ?? "";
      const raw = await response.text();
      const text = type.includes("html") ? htmlToText(raw) : raw;
      const header = `URL: ${response.url}\nStatus: ${response.status}${input.prompt ? `\nGesucht: ${input.prompt}` : ""}\n\n`;
      return { status: response.ok ? "completed" : "failed", content: header + truncate(text, MAX_FETCH_CHARS) };
    } catch (error) {
      return fail(error instanceof Error ? error.message : "Abruf fehlgeschlagen.");
    }
  }
};

/**
 * Websuche über eine eigene SearXNG-Instanz (lokal, ohne API-Key, ohne Filter eines Anbieters).
 * Start: docker run -d -p 8888:8080 searxng/searxng  (in settings.yml "json" unter search.formats freischalten)
 */
export const webSearchTool: ToolDefinition = {
  name: "web_search",
  description: "Websuche (SearXNG). Liefert Titel, URL und Ausschnitt. Mit allowed_domains/blocked_domains filtern.",
  dangerLevel: "low",
  readOnly: true,
  inputSchema: {
    type: "object",
    properties: {
      query: { type: "string" },
      allowed_domains: { type: "array", items: { type: "string" } },
      blocked_domains: { type: "array", items: { type: "string" } }
    },
    required: ["query"]
  },
  permissionTarget: (input) => (typeof input.query === "string" ? input.query : undefined),
  async execute(input, context) {
    const query = requireString(input, "query");
    if (!query) return fail("Parameter query fehlt.");
    const base = context.services.webSearchUrl ?? process.env.PROLETARIA_SEARXNG_URL ?? "http://localhost:8888";
    const allowed = Array.isArray(input.allowed_domains) ? (input.allowed_domains as string[]) : [];
    const blocked = Array.isArray(input.blocked_domains) ? (input.blocked_domains as string[]) : [];
    const q = allowed.length ? `${query} ${allowed.map((d) => `site:${d}`).join(" OR ")}` : query;
    try {
      const response = await fetch(`${base.replace(/\/$/, "")}/search?format=json&q=${encodeURIComponent(q)}`, {
        signal: AbortSignal.timeout(20_000)
      });
      if (!response.ok) return fail(`SearXNG antwortet mit ${response.status} (${base}). JSON-Format in settings.yml freigeschaltet?`);
      const data = (await response.json()) as { results?: Array<{ title: string; url: string; content?: string }> };
      const results = (data.results ?? [])
        .filter((r) => !blocked.some((d) => r.url.includes(d)))
        .slice(0, 10)
        .map((r, i) => `${i + 1}. ${r.title}\n   ${r.url}\n   ${(r.content ?? "").slice(0, 300)}`);
      return ok(results.length ? results.join("\n\n") : "Keine Ergebnisse.");
    } catch (error) {
      return fail(`Websuche nicht erreichbar (${base}): ${error instanceof Error ? error.message : error}. PROLETARIA_SEARXNG_URL setzen.`);
    }
  }
};
