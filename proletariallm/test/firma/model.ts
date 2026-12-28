import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { runProcess } from "@/runtime/tools/core/util";
import { tempDir } from "../helpers";

export type Reply = string | { tool: string; input: Record<string, unknown> };
interface Request { messages: Array<{ role: string; content: unknown }> }

/** Antwortet wie ein OpenAI-kompatibler Server. answer entscheidet anhand der Nachrichten. */
export function fakeModel(answer: (texts: string[], request: Request) => Reply | Promise<Reply>) {
  const seen: string[][] = [];
  const server = Bun.serve({
    port: 0, hostname: "127.0.0.1", idleTimeout: 0,
    async fetch(request) {
      if (!new URL(request.url).pathname.endsWith("/chat/completions")) return new Response("{}", { status: 404 });
      const body = (await request.json()) as Request;
      const texts = body.messages.map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content ?? "")));
      seen.push(texts);
      const reply = await answer(texts, body);
      const delta = typeof reply === "string" ? { content: reply } : { tool_calls: [{ index: 0, id: crypto.randomUUID(), type: "function", function: { name: reply.tool, arguments: JSON.stringify(reply.input) } }] };
      const chunks = [{ choices: [{ index: 0, delta }] }, { choices: [{ index: 0, delta: {}, finish_reason: typeof reply === "string" ? "stop" : "tool_calls" }] }];
      return new Response(`${chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join("")}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
    }
  });
  return { url: `http://127.0.0.1:${server.port}/v1`, seen, stop: () => server.stop(true) };
}

/** Schreibt neu.txt, der Prüfer ist zufrieden, das Notizbuch bekommt einen Satz. */
export const willing = (texts: string[]): Reply => {
  if (texts[0].includes("Notizbuch")) return "- neu.txt liegt im Hauptordner";
  if (texts[0].includes("Code-Prüfer")) return "Passt.\nURTEIL: OK";
  return texts.some((t) => t.includes("Setze genau EINE Aufgabe")) && texts.at(-1)!.includes("Setze genau EINE Aufgabe") ? { tool: "write", input: { file_path: "neu.txt", content: "neu\n" } } : "Fertig.";
};

export const git = async (cwd: string, ...args: string[]) => {
  const r = await runProcess("git", ["-C", cwd, ...args]);
  if (r.code !== 0) throw new Error(r.stderr);
  return r.stdout.trim();
};

/** Ein Projekt mit einem Commit; die Einstellungen zeigen auf das falsche Modell und bleiben unversioniert. */
export async function project(baseUrl: string, env: Record<string, string> = {}): Promise<string> {
  const dir = await tempDir("plm-projekt-");
  await git(dir, "init", "-b", "main");
  await git(dir, "config", "user.name", "Test");
  await git(dir, "config", "user.email", "test@example.org");
  await writeFile(join(dir, ".gitignore"), ".proletaria/\nnode_modules/\n");
  await writeFile(join(dir, "a.txt"), "alt\n");
  await git(dir, "add", ".");
  await git(dir, "commit", "-m", "Start");
  await mkdir(join(dir, ".proletaria"), { recursive: true });
  await writeFile(join(dir, ".proletaria", "settings.json"), JSON.stringify({ provider: "openai-compatible", model: "attrappe", baseUrl, env, collectTraces: false }));
  return dir;
}
