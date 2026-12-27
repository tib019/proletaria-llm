import { expect, test } from "bun:test";
import { UiHub, type HubDeps } from "@/client/web/hub";
import { emptyState } from "@/client/web/state";
import { createToolServices } from "@/runtime/tools";

function setup(runTurn: (hub: UiHub, text: string) => Promise<void>) {
  const services = createToolServices();
  const calls: string[] = [];
  let hub: UiHub;
  const deps: HubDeps = {
    services,
    runTurn: (text) => runTurn(hub, text),
    saveImages: async (uploads) => uploads.map((u) => ({ id: u.name, name: u.name, width: 1, height: 1 })),
    image: async () => undefined,
    items: () => [],
    status: () => emptyState().status,
    newSession: async () => { calls.push("neu"); },
    openSession: async (id) => { calls.push(`öffnen ${id}`); },
    setMode: (mode) => { calls.push(mode); },
    setReasoning: (value) => { calls.push(value); },
    antiKi: { read: async () => ({}), analyze: async () => undefined },
    design: {} as HubDeps["design"],
    startDatabase: async () => undefined,
    plans: async () => [],
    plan: async () => { throw new Error("Plan nicht gefunden"); },
    runPlan: async () => undefined,
    sessions: async () => [],
    info: () => ({ skills: [], commands: [], agents: [], tools: [], plugins: [], mcp: [], hooks: 0, guard: true })
  };
  hub = new UiHub(deps);
  return { hub, services, calls };
}
const until = async (check: () => boolean) => { for (let i = 0; i < 200 && !check(); i += 1) await Bun.sleep(5); expect(check()).toBe(true); };

test("ein Auftrag: Ereignisse kommen an, und wer später dazukommt, sieht denselben Stand", async () => {
  const { hub } = setup(async (h) => { h.events.onText?.("Hallo"); });
  const seen: string[] = [];
  hub.subscribe((e) => seen.push(e.type));
  await hub.handle({ type: "send", text: "los" });
  await until(() => !hub.snapshot().running);
  expect(seen).toEqual(["turn_start", "user", "text", "todos", "status", "turn_end"]);
  expect(hub.snapshot().items.map((i) => i.kind)).toEqual(["user", "assistant"]);
});
test("während der Agent arbeitet, startet kein zweiter Auftrag und kein Sitzungswechsel", async () => {
  let release = () => {};
  let runs = 0;
  const { hub, calls } = setup(async () => { runs += 1; await new Promise<void>((done) => { release = done; }); });
  await hub.handle({ type: "send", text: "eins" });
  await expect(hub.handle({ type: "send", text: "zwei" })).rejects.toThrow("arbeitet noch");
  await expect(hub.handle({ type: "new_session" })).rejects.toThrow("arbeitet noch");
  release();
  await until(() => !hub.snapshot().running);
  expect(runs).toBe(1);
  expect(calls).toEqual([]);
});
test("Rückfrage steht im Stand, eine falsche Antwort-Kennung ändert nichts, „immer“ gilt für das Werkzeug", async () => {
  const answers: boolean[] = [];
  const { hub, services } = setup(async () => {
    answers.push(await services.askPermission!("bash", { command: "npm test" }, "Shell"));
    answers.push(await services.askPermission!("bash", { command: "npm run x" }, "Shell"));
  });
  await hub.handle({ type: "send", text: "los" });
  await until(() => hub.snapshot().question !== null);
  const question = hub.snapshot().question!;
  expect(question).toMatchObject({ kind: "permission", toolName: "bash", detail: "npm test", canAlways: true });
  await hub.handle({ type: "answer", id: "andere", value: "once" });
  expect(hub.snapshot().question).not.toBeNull();
  await hub.handle({ type: "answer", id: question.id, value: "always" });
  await until(() => !hub.snapshot().running);
  expect(answers).toEqual([true, true]);
});
test("Guard-Rückfragen kennen kein „immer“", async () => {
  const answers: boolean[] = [];
  const { hub, services } = setup(async () => { answers.push(await services.askPermission!("bash", { command: "rm" }, "Guard: gefährlich")); });
  await hub.handle({ type: "send", text: "los" });
  await until(() => hub.snapshot().question !== null);
  const question = hub.snapshot().question!;
  expect(question).toMatchObject({ canAlways: false });
  await hub.handle({ type: "answer", id: question.id, value: "always" });
  await until(() => !hub.snapshot().running);
  expect(answers).toEqual([false]);
});
test("Stopp bricht ab und lehnt eine offene Rückfrage ab", async () => {
  const answers: boolean[] = [];
  const { hub, services } = setup(async () => { answers.push(await services.askPermission!("bash", { command: "x" }, "")); });
  await hub.handle({ type: "send", text: "los" });
  await until(() => hub.snapshot().question !== null);
  await hub.handle({ type: "stop" });
  await until(() => !hub.snapshot().running);
  expect(answers).toEqual([false]);
  expect(services.signal!.aborted).toBe(true);
});
test("ein Fehler im Lauf wird gezeigt, danach geht es weiter", async () => {
  const { hub } = setup(async () => { throw new Error("Ollama nicht erreichbar"); });
  await hub.handle({ type: "send", text: "los" });
  await until(() => !hub.snapshot().running);
  expect(hub.snapshot().items.at(-1)).toMatchObject({ kind: "notice", level: "error", text: "Ollama nicht erreichbar" });
});
test("zum Erlauben steht alles ungekürzt da, auch bei fremden Werkzeugen", async () => {
  const { hub, services } = setup(async () => {
    await services.askPermission!("bash", { command: `echo ${"x".repeat(300)} && rm wichtig` }, "");
    await services.askPermission!("mcp__a__b", { query: "harmlos", loeschen: true }, "");
  });
  await hub.handle({ type: "send", text: "los" });
  await until(() => hub.snapshot().question !== null);
  const first = hub.snapshot().question!;
  expect(first).toMatchObject({ detail: expect.stringContaining("rm wichtig") });
  await hub.handle({ type: "answer", id: first.id, value: "no" });
  await until(() => hub.snapshot().question !== null && hub.snapshot().question!.id !== first.id);
  expect(hub.snapshot().question).toMatchObject({ detail: expect.stringContaining("loeschen") });
  await hub.handle({ type: "stop" });
});
test("ein unbekannter Rechte-Modus wird nicht übernommen", async () => {
  const { hub, calls } = setup(async () => {});
  await expect(hub.handle({ type: "set_mode", mode: "alles" as never })).rejects.toThrow("Unbekannter Modus");
  expect(calls).toEqual([]);
});
test("nach dem Anhalten steht das im Verlauf", async () => {
  const { hub, services } = setup(async () => { await new Promise((done) => services.signal!.addEventListener("abort", done)); });
  await hub.handle({ type: "send", text: "los" });
  await hub.handle({ type: "stop" });
  await until(() => !hub.snapshot().running);
  expect(hub.snapshot().items.at(-1)).toMatchObject({ kind: "notice", level: "info", text: "Angehalten." });
});
test("die Rückfrage verschweigt keine wirksame Angabe", async () => {
  const { hub, services } = setup(async () => {});
  const detail = async (tool: string, input: Record<string, unknown>) => {
    const done = services.askPermission!(tool, input, "x");
    await until(() => hub.snapshot().question !== null);
    const question = hub.snapshot().question!;
    await hub.handle({ type: "answer", id: question.id, value: "no" });
    await done;
    return question.kind === "permission" ? question.detail : "";
  };
  expect(await detail("bash", { command: "npm start", run_in_background: true })).toContain("run_in_background: true");
  expect(await detail("Subagent: edit", { file_path: "a.ts", old_string: "a", new_string: "b", replace_all: true })).toContain("replace_all: true");
  expect(await detail("mcp__fs__file-write", { file_path: "a.ts", content: "geheimer Inhalt" })).toContain("geheimer Inhalt");
});
const upload = (name: string) => ({ name, type: "image/png" as const, data: "AA" });
test("Bilder allein sind ein Auftrag und erscheinen im Verlauf", async () => {
  const { hub } = setup(async () => undefined);
  await hub.handle({ type: "send", text: "", images: [upload("a.png")] });
  await until(() => !hub.snapshot().running);
  expect(hub.snapshot().items[0]).toMatchObject({ kind: "user", text: "", images: [{ name: "a.png" }] });
});
test("mehr als vier Bilder oder Bilder an /plan werden abgelehnt", async () => {
  const { hub } = setup(async () => undefined);
  await expect(hub.handle({ type: "send", text: "x", images: [1, 2, 3, 4, 5].map((n) => upload(`${n}.png`)) })).rejects.toThrow("Höchstens 4 Bilder");
  await expect(hub.handle({ type: "send", text: "/plan a.md", images: [upload("a.png")] })).rejects.toThrow("/plan nimmt keine Bilder");
  expect(hub.snapshot().items).toEqual([]);
});
