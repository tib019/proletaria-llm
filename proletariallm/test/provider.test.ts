import { expect, test } from "bun:test";
import { OpenAICompatibleAdapter } from "@/provider/adapters";
import type { ProviderStreamEvent } from "@/provider/core/contracts";

test("SSE: Text, Reasoning und zerstückelte Tool-Call-Argumente werden zusammengesetzt", async () => {
  let body: Record<string, unknown> = {};
  const chunks = [
    { choices: [{ delta: { reasoning: "überlege" } }] },
    { choices: [{ delta: { content: "Ich " } }] },
    { choices: [{ delta: { content: "schaue." } }] },
    { choices: [{ delta: { tool_calls: [{ index: 0, id: "call_1", function: { name: "bash", arguments: "{\"comm" } }] } }] },
    { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: "and\":\"ls\"}" } }] } }] }
  ];
  const server = Bun.serve({
    port: 0,
    async fetch(req) {
      body = await req.json();
      const text = chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join("") + "data: [DONE]\n\n";
      return new Response(text, { headers: { "content-type": "text/event-stream" } });
    }
  });
  const adapter = new OpenAICompatibleAdapter({ baseUrl: `http://localhost:${server.port}/v1` });
  const events: ProviderStreamEvent[] = [];
  for await (const e of adapter.stream({ model: "m", messages: [], systemPrompt: "SYS", allowTools: true, tools: [{ name: "bash", description: "d" }] })) events.push(e);
  server.stop();

  expect(body.stream).toBe(true);
  expect((body.messages as Array<{ role: string; content: string }>)[0]).toEqual({ role: "system", content: "SYS" });
  expect(events.filter((e) => e.type === "text_delta").map((e) => (e as { text: string }).text).join("")).toBe("Ich schaue.");
  expect(events.some((e) => e.type === "reasoning_delta")).toBe(true);
  const call = events.find((e) => e.type === "tool_call") as { input: Record<string, unknown>; toolCallId: string };
  expect(call.input).toEqual({ command: "ls" });
  expect(call.toolCallId).toBe("call_1");
});
test("Bilder gehen als image_url mit, reiner Text bleibt eine Zeichenkette", async () => {
  let body: { messages: Array<{ content: unknown }> } = { messages: [] };
  const server = Bun.serve({ port: 0, async fetch(req) { body = await req.json(); return new Response("data: [DONE]\n\n"); } });
  const adapter = new OpenAICompatibleAdapter({ baseUrl: `http://localhost:${server.port}/v1` });
  const user = (parts: unknown[]) => ({ id: "1", role: "user", createdAt: "", parts }) as never;
  const image = { type: "image", id: "x", name: "a.png", width: 1, height: 1, data: "data:image/png;base64,AA" };
  for await (const _ of adapter.stream({ model: "m", allowTools: false, messages: [user([{ type: "text", text: "nur Text" }]), user([{ type: "text", text: "sieh" }, image]), user([{ type: "text", text: "" }, image])] })) { /* leeren */ }
  server.stop();
  const url = { type: "image_url", image_url: { url: image.data } };
  expect(body.messages.map((m) => m.content)).toEqual(["nur Text", [{ type: "text", text: "sieh" }, url], [url]]);
});
test("Ollama meldet, ob das Modell Bilder kann; andere Server bleiben offen", async () => {
  const ask = async (reply: () => Response) => {
    const server = Bun.serve({ port: 0, fetch: (req) => (new URL(req.url).pathname === "/api/show" ? reply() : new Response("", { status: 500 })) });
    try { return await new OpenAICompatibleAdapter({ baseUrl: `http://localhost:${server.port}/v1` }).vision("m"); } finally { server.stop(); }
  };
  expect(await ask(() => Response.json({ capabilities: ["completion", "vision"] }))).toBe(true);
  expect(await ask(() => Response.json({ capabilities: ["completion"] }))).toBe(false);
  expect(await ask(() => new Response("", { status: 404 }))).toBeUndefined();
});
test("llama-server meldet Bilder über /props", async () => {
  for (const vision of [true, false]) {
    const server = Bun.serve({ port: 0, fetch: (req) => (new URL(req.url).pathname === "/props" ? Response.json({ modalities: { vision, audio: false } }) : new Response("", { status: 404 })) });
    try { expect(await new OpenAICompatibleAdapter({ baseUrl: `http://localhost:${server.port}/v1` }).vision("m")).toBe(vision); } finally { server.stop(); }
  }
});
test("Werkzeugaufruf im Entstehen: Name, Datei und Umfang kommen vor dem fertigen Aufruf", async () => {
  const part = (args: string, name?: string) => `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, ...(name ? { id: "c" } : {}), function: { name, arguments: args } }] } }] })}\n\n`;
  const server = Bun.serve({ port: 0, fetch: () => new Response([part("{", "write"), part("\"file_path\":\"C:\\\\a\\\\stil"), part(".css\",\"content\":\""), part("a\\nb\"}"), "data: [DONE]\n\n"].join("")) });
  const events: ProviderStreamEvent[] = [];
  for await (const e of new OpenAICompatibleAdapter({ baseUrl: `http://localhost:${server.port}/v1` }).stream({ model: "m", messages: [], allowTools: true })) events.push(e);
  server.stop();
  const progress = events.filter((e) => e.type === "tool_progress");
  expect(progress[0]).toEqual({ type: "tool_progress", toolName: "write", path: undefined, chars: 1 });
  // Der Pfad erscheint erst, wenn er vollständig ist
  expect(progress[1]).toMatchObject({ toolName: "write", path: "C:\\a\\stil.css" });
  expect(events.findLastIndex((e) => e.type === "tool_progress")).toBeLessThan(events.findIndex((e) => e.type === "tool_call"));
});
test("tausend kleine Stücke werden nicht tausend Meldungen", async () => {
  const part = (args: string, name?: string) => `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, function: { name, arguments: args } }] } }] })}\n\n`;
  const server = Bun.serve({ port: 0, fetch: () => new Response(part("{\"content\":\"", "write") + part("x").repeat(1000) + part("\"}")) });
  let count = 0;
  for await (const e of new OpenAICompatibleAdapter({ baseUrl: `http://localhost:${server.port}/v1` }).stream({ model: "m", messages: [], allowTools: true })) if (e.type === "tool_progress") count += 1;
  server.stop();
  expect(count).toBeGreaterThan(0);
  expect(count).toBeLessThan(50);
});
