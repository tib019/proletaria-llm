# Oberfläche, Stufe 1: Agent und Einstellungen – Implementierungsplan

> **Für Claude:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development oder superpowers:executing-plans. **Für ProletariaLLM:** Das Format passt zum Plan-Modus (`proletaria --plan`).

**Ziel:** `proletaria --ui` öffnet eine Oberfläche, in der man den Agenten vollständig bedienen kann.

**Aufbau:** Ein `UiHub` übersetzt die Ereignisse des Agenten in `UiEvent`. Die Funktion `applyEvent` macht daraus den Zustand, auf dem Server und im Browser gleich. Ein kleiner Bun-Server liefert die Seite aus und hält die Verbindung.

**Technik:** Bun 1.5, TypeScript, React 19, marked (schon vorhanden).

**Entwurf:** `docs/superpowers/specs/2026-12-26-oberflaeche-design.md`

## Regeln für jede Aufgabe
- Alle Pfade gelten ab dem Repo-Ordner, der Code liegt unter `proletariallm/`. Kurze Pfade wie `src/…` meinen `proletariallm/src/…`. Importe innerhalb von `src` mit `@/`, innerhalb von `ui/` relativ.
- Codeblöcke mit `ts`, `tsx`, `css` oder `html` wörtlich übernehmen. Blöcke mit `text` legen Namen, Typen und Verhalten fest, den Rumpf schreibst du.
- Zuerst den Test anlegen, dann den Code.
- Keine neuen Pakete, kein `dangerouslySetInnerHTML`, kein `any`.
- Texte in der Oberfläche deutsch, kurz, mit echten Umlauten.
- Bestehendes Verhalten im Terminal bleibt gleich.

## Prüfbefehle für jede Aufgabe
```bash
bun run --cwd proletariallm check
bun --cwd=proletariallm test test/ui
```

## Worauf die Abnahme besonders schaut
1. Seite neu laden, während der Agent arbeitet oder fragt: alles ist noch da (T04, T05).
2. Eine fremde Webseite versucht, den Agenten zu steuern: abgewiesen (T05).
3. Zweimal senden, während der Agent arbeitet: Hinweis statt zweitem Lauf (T04).
4. Stopp während eines langen Befehls: der Befehl endet, die Sitzung bleibt benutzbar (T01).
5. HTML oder `javascript:`-Links in einer Antwort: nur Text (T06).

## Vorbereitung (macht Claude, nicht ProletariaLLM)
Branch `feat/oberflaeche` anlegen, Pakete `react@19`, `react-dom@19`, `@types/react@19`, `@types/react-dom@19` aufnehmen, in `tsconfig.json` unter `compilerOptions` den Eintrag `"jsx": "react-jsx"` ergänzen. In `docs/assistant/CONTEXT.md` und `docs/project/SCOPE.md` die Zeilen „keine GUI“ und „Web-Frontend“ durch einen Verweis auf den Entwurf ersetzen. Alles zusammen mit Entwurf und Plan committen.

---

# T01 – Laufende Antwort anhalten

**Warum:** Bisher kann man den Agenten nur beenden, nicht anhalten.

**Schritt 1.** Neue Datei `proletariallm/test/ui/stop.test.ts`:
```ts
import { expect, test } from "bun:test";
import { QueryEngine } from "@/core/agent";
import type { ProviderAdapter, ProviderRequest, ProviderStreamEvent } from "@/provider/core/contracts";
import { bashTool, createToolRegistry, createToolServices } from "@/runtime/tools";
import { createAppState } from "@/state/app";
import { createSessionState } from "@/state/session";
import { createStore } from "@/state/store";
import { asSessionId } from "@/shared/types";
import { tempDir } from "../helpers";

async function setup(stream: (request: ProviderRequest) => AsyncIterable<ProviderStreamEvent>) {
  const cwd = await tempDir();
  const app = createAppState();
  app.permissionContext.mode = "bypassPermissions";
  app.config.permissionMode = "bypassPermissions";
  const controller = new AbortController();
  const sessionStore = createStore(createSessionState(asSessionId("s1"), cwd));
  const provider: ProviderAdapter = { id: "test", capabilities: { supported: [] }, stream };
  const engine = new QueryEngine({
    provider, sessionStore, toolRegistry: createToolRegistry([bashTool]), appStore: createStore(app),
    runtimeContext: { cwd, isGitRepository: false }, services: createToolServices({ signal: controller.signal })
  });
  return { engine, controller, parts: () => sessionStore.getState().messages.flatMap((m) => m.parts) };
}

test("Stopp während der Antwort: der bisherige Text bleibt, kein Fehler", async () => {
  const { engine, controller, parts } = await setup(async function* (request) {
    yield { type: "text_delta", text: "halb fertig" };
    await new Promise((done) => request.signal!.addEventListener("abort", done));
    yield { type: "error", message: "aborted" };
  });
  setTimeout(() => controller.abort(), 50);
  expect((await engine.runTurn({ prompt: "los" })).stoppedBy).toBe("aborted");
  expect(parts().some((p) => p.type === "text" && p.text.includes("halb fertig"))).toBe(true);
});

test("Stopp während eines Befehls: er endet, und jeder Aufruf hat ein Ergebnis", async () => {
  const { engine, controller, parts } = await setup(async function* () {
    yield { type: "tool_call", toolName: "bash", toolCallId: "1", input: { command: "sleep 20" } };
    yield { type: "tool_call", toolName: "bash", toolCallId: "2", input: { command: "echo zwei" } };
    yield { type: "completed" };
  });
  const started = Date.now();
  setTimeout(() => controller.abort(), 1000);
  expect((await engine.runTurn({ prompt: "los" })).stoppedBy).toBe("aborted");
  expect(Date.now() - started).toBeLessThan(10_000);
  const results = parts().filter((p) => p.type === "tool_result");
  expect(results).toHaveLength(2);
  expect(results.every((p) => p.type === "tool_result" && !p.output.includes("zwei"))).toBe(true);
}, 30_000);
```

**Schritt 2.** Diese Felder ergänzen:
```text
src/runtime/tools/contracts/toolContracts.ts  ToolServices.signal?: AbortSignal      Stopp für den laufenden Auftrag
src/runtime/tools/contracts/toolContracts.ts  ToolServices.promptTokens?: number     zuletzt gemessene Tokens der Anfrage
src/provider/core/contracts.ts                ProviderRequest.signal?: AbortSignal
src/core/agent/types.ts                       AgentTurnResult.stoppedBy zusätzlich "aborted"
```

**Schritt 3.** Verhalten:
```text
queryLoop.ts    request.signal = services.signal. Nach jedem Stream-Ereignis, nach dem Stream, vor jedem
                Werkzeug und nach jedem Werkzeug prüfen, ob services.signal?.aborted.
                Bei Stopp: vorhandenen Text als Assistenten-Nachricht speichern. Schon gespeicherte
                Werkzeugaufrufe ohne Ergebnis bekommen "[Vom Nutzer angehalten]" als Fehlerergebnis.
                Rückgabe { assistantText: lastText, passes: passes + 1, stoppedBy: "aborted" }.
                Ein Stopp löst nie einen neuen Verbindungsversuch und keinen Stop-Hook aus.
                Nach dem Stream: services.promptTokens = promptTokens, falls gemessen.
openaiCompatible/index.ts
                longFetch verbindet init.signal und die Zeitgrenze mit AbortSignal.any. Beide Aufrufe
                übergeben signal: request.signal.
bashTool.ts     Läuft der Befehl im Vordergrund und kommt der Stopp, killTree(child) aufrufen und mit
                fail("Vom Nutzer angehalten.") enden. Den Listener danach entfernen.
runtime.ts      Subagenten und Plan-Agenten bekommen signal: services.signal in createToolServices.
```

## Prüfung
Beide neuen Tests sind grün.

```bash
git add proletariallm/test/ui/stop.test.ts proletariallm/src/runtime/tools/contracts/toolContracts.ts proletariallm/src/provider/core/contracts.ts proletariallm/src/core/agent/types.ts proletariallm/src/core/agent/queryLoop.ts proletariallm/src/provider/adapters/openaiCompatible/index.ts proletariallm/src/runtime/tools/core/bashTool.ts proletariallm/src/core/app/runtime.ts
git commit -m "feat(agent): laufende Antwort anhalten"
```

# T02 – Zustand der Oberfläche

**Schritt 1.** Neue Datei `proletariallm/test/ui/state.test.ts`:
```ts
import { expect, test } from "bun:test";
import { applyEvent, emptyState, summarize, type UiEvent } from "@/client/web/state";

const run = (...events: UiEvent[]) => events.reduce(applyEvent, emptyState());

test("Textstücke werden eine Antwort, nach einem Werkzeug beginnt eine neue", () => {
  const { items } = run(
    { type: "user", text: "los" }, { type: "text", text: "Ich " }, { type: "text", text: "lese." },
    { type: "tool_start", name: "read", input: { file_path: "a.ts" } }, { type: "tool_end", status: "completed", output: "x" },
    { type: "text", text: "Fertig." }
  );
  expect(items.map((i) => i.kind)).toEqual(["user", "assistant", "tool", "assistant"]);
  expect(items[1]).toMatchObject({ text: "Ich lese." });
  expect(new Set(items.map((i) => i.id)).size).toBe(4);
});
test("Schritte eines Subagenten liegen in seinem Aufruf: das Ende gehört zum zuletzt gestarteten", () => {
  const { items } = run(
    { type: "tool_start", name: "task", input: { description: "suchen" } },
    { type: "tool_start", name: "Subagent: read", input: { file_path: "b.ts" } },
    { type: "tool_end", status: "failed", output: "fehlt" }
  );
  expect(items.map((i) => i.kind === "tool" && i.status)).toEqual(["running", "failed"]);
});
test("Änderungen an Dateien werden als vorher und nachher festgehalten", () => {
  const { items } = run(
    { type: "tool_start", name: "edit", input: { file_path: "a.ts", old_string: "alt", new_string: "neu" } },
    { type: "tool_end", status: "completed", output: "ok" },
    { type: "tool_start", name: "write", input: { file_path: "b.ts", content: "ganz neu" } },
    { type: "tool_end", status: "completed", output: "ok" }
  );
  expect(items[0]).toMatchObject({ edits: [{ path: "a.ts", before: "alt", after: "neu" }] });
  expect(items[1]).toMatchObject({ edits: [{ path: "b.ts", before: "", after: "ganz neu" }] });
});
test("Ende eines Laufs schließt offene Schritte und Rückfragen", () => {
  const state = run(
    { type: "turn_start" }, { type: "tool_start", name: "bash", input: { command: "x" } },
    { type: "question", question: { id: "q1", kind: "question", text: "Welche?", options: ["a"] } }, { type: "turn_end" }
  );
  expect(state.running).toBe(false);
  expect(state.question).toBeNull();
  expect(state.items[0]).toMatchObject({ status: "failed" });
});
test("applyEvent verändert den alten Zustand nicht", () => {
  const before = run({ type: "text", text: "a" });
  applyEvent(before, { type: "text", text: "b" });
  expect(before.items[0]).toMatchObject({ text: "a" });
});
test("Kurzfassung eines Aufrufs", () => {
  expect(summarize({ command: "git status" })).toBe("git status");
  expect(summarize({ file_path: "x".repeat(200) })).toHaveLength(120);
});
```

**Schritt 2.** Neue Datei `proletariallm/src/client/web/state.ts`. Diese Typen stehen am Anfang:
```ts
import type { PermissionMode } from "@/shared/types";

export type ToolStatus = "running" | "completed" | "failed" | "blocked";
export interface FileEdit { path: string; before: string; after: string }
export interface UiTodo { content: string; status: "pending" | "in_progress" | "completed" }

export type UiItem =
  | { id: string; kind: "user" | "assistant" | "thinking"; text: string }
  | { id: string; kind: "notice"; text: string; level: "info" | "error" }
  | { id: string; kind: "tool"; name: string; summary: string; status: ToolStatus; output: string; edits: FileEdit[] };

export type UiQuestion =
  | { id: string; kind: "permission"; toolName: string; detail: string; reason: string; canAlways: boolean }
  | { id: string; kind: "question"; text: string; options: string[] };

export interface UiStatus {
  cwd: string;
  sessionId: string;
  model: string;
  mode: PermissionMode;
  reasoning: "on" | "off" | null;
  /** Füllung des Kontextfensters in Prozent, null vor der ersten Antwort */
  contextPercent: number | null;
}

export interface UiState {
  items: UiItem[];
  running: boolean;
  question: UiQuestion | null;
  todos: UiTodo[];
  status: UiStatus;
}

export type UiEvent =
  | { type: "reset"; state: UiState }
  | { type: "user"; text: string }
  | { type: "text"; text: string }
  | { type: "reasoning"; text: string }
  | { type: "notice"; text: string; level: "info" | "error" }
  | { type: "tool_start"; name: string; input: Record<string, unknown> }
  | { type: "tool_end"; status: Exclude<ToolStatus, "running">; output: string }
  | { type: "question"; question: UiQuestion | null }
  | { type: "todos"; todos: UiTodo[] }
  | { type: "status"; status: UiStatus }
  | { type: "turn_start" }
  | { type: "turn_end" };

export type ClientMessage =
  | { type: "send"; text: string }
  | { type: "stop" }
  | { type: "answer"; id: string; value: string }
  | { type: "new_session" }
  | { type: "open_session"; id: string }
  | { type: "set_mode"; mode: PermissionMode }
  | { type: "set_reasoning"; value: "on" | "off" };

export interface SessionSummary { id: string; title: string; updatedAt: string; messages: number }
export interface UiEntry { name: string; detail: string; error?: boolean }
export interface UiInfo {
  skills: UiEntry[];
  commands: UiEntry[];
  agents: UiEntry[];
  tools: UiEntry[];
  plugins: UiEntry[];
  mcp: UiEntry[];
  hooks: number;
  guard: boolean;
}
```

**Schritt 3.** Darunter diese Funktionen, alle ohne Seiteneffekte:
```text
emptyState(status?: UiStatus): UiState        ohne Angabe leere Texte, mode "default", reasoning null, contextPercent null
summarize(input: Record<string, unknown>): string
    erster Text aus command, file_path, pattern, url, query, description, skill, sonst JSON; länger als 120 Zeichen:
    die ersten 119 und "…"
applyEvent(state: UiState, event: UiEvent): UiState
    text/reasoning hängen an den letzten Eintrag an, wenn er assistant/thinking ist, sonst neuer Eintrag
    neue id = String(Zahl der letzten id + 1), beginnend bei "1"
    tool_end schließt den letzten Eintrag mit status "running"; gibt es keinen, bleibt der Zustand gleich
    output auf 20 000 Zeichen kürzen
    edits: edit → old_string/new_string, multi_edit → je Eintrag aus edits, write → before "" und content, sonst leer
           Präfix wie "Subagent: " oder "T04 Umsetzer: " vor dem Werkzeugnamen dabei ignorieren
    turn_start setzt running; turn_end löscht running und question, offene Werkzeuge werden "failed"
```

## Prüfung
Alle Tests in `state.test.ts` sind grün.

```bash
git add proletariallm/test/ui/state.test.ts proletariallm/src/client/web/state.ts
git commit -m "feat(ui): Zustand und Ereignisse der Oberfläche"
```

# T03 – Gespeicherte Sitzungen anzeigen

**Schritt 1.** Neue Datei `proletariallm/test/ui/history.test.ts`:
```ts
import { expect, test } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { itemsFromMessages, listSessions } from "@/client/web/history";
import { createPersistencePaths, LocalStateRepository } from "@/persistence/storage";
import { createAssistantTurnMessage, createToolResultMessage, createUserTextMessage } from "@/shared/messages";
import { asSessionId } from "@/shared/types";
import { appendSessionMessage, createSessionState } from "@/state/session";
import { tempDir } from "../helpers";

const id = asSessionId("s1");
const user = (text: string, source: "user" | "system" = "user") => createUserTextMessage(id, text, { source, visibility: "normal" });

test("aus Nachrichten werden dieselben Einträge wie live, ohne interne Hinweise", () => {
  const items = itemsFromMessages([
    user("Baue das\n\n<system-reminder>\ngeheim\n</system-reminder>"),
    createAssistantTurnMessage(id, "Mache ich.", [{ toolName: "read", toolCallId: "1", input: { file_path: "a.ts" } }], { source: "assistant", visibility: "normal" }),
    createToolResultMessage(id, "read", "1", "Inhalt", false, { source: "tool", visibility: "normal" }),
    user("mach weiter", "system")
  ]);
  expect(items.map((i) => i.kind)).toEqual(["user", "assistant", "tool"]);
  expect(items[0]).toMatchObject({ text: "Baue das" });
  expect(items[2]).toMatchObject({ summary: "a.ts", status: "completed", output: "Inhalt" });
});
test("Liste: neueste zuerst, leere und kaputte Sitzungen fehlen", async () => {
  const cwd = await tempDir();
  const paths = createPersistencePaths(cwd);
  const repository = new LocalStateRepository(paths);
  const save = async (name: string, updated: string, text?: string) => {
    let session = createSessionState(asSessionId(name), cwd);
    if (text) session = appendSessionMessage(session, user(text));
    await repository.saveSessionState({ ...session, context: { ...session.context, lastUpdatedAt: updated } });
  };
  await save("alt", "2026-01-01T00:00:00.000Z", "erste Frage");
  await save("neu", "2026-02-01T00:00:00.000Z", "zweite Frage");
  await save("leer", "2026-03-01T00:00:00.000Z");
  await mkdir(paths.sessionsDir, { recursive: true });
  await writeFile(join(paths.sessionsDir, "kaputt.json"), "{");
  const sessions = await listSessions(cwd);
  expect(sessions.map((s) => s.id)).toEqual(["neu", "alt"]);
  expect(sessions[0]).toMatchObject({ title: "zweite Frage", messages: 1 });
});
```

**Schritt 2.** Neue Datei `proletariallm/src/client/web/history.ts`:
```text
itemsFromMessages(messages: RuntimeMessage[]): UiItem[]
    baut Ereignisse und nutzt applyEvent aus ./state. Nutzertext nur bei metadata.source "user" und nur bis
    "<system-reminder>". Ergebnisse gehören über toolCallId zu ihrem Aufruf. Aufrufe ohne Ergebnis: "failed".
listSessions(cwd: string): Promise<SessionSummary[]>
    liest alle *.json aus createPersistencePaths(cwd).sessionsDir. Fehlt der Ordner: leere Liste.
    title = erster Nutzertext in einer Zeile, höchstens 80 Zeichen. Höchstens 50 Einträge.
```

## Prüfung
Alle Tests in `history.test.ts` sind grün.

```bash
git add proletariallm/test/ui/history.test.ts proletariallm/src/client/web/history.ts
git commit -m "feat(ui): gespeicherte Sitzungen lesen"
```

# T04 – Vermittler zwischen Agent und Oberfläche

**Schritt 1.** Neue Datei `proletariallm/test/ui/hub.test.ts`:
```ts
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
    items: () => [],
    status: () => emptyState().status,
    newSession: async () => { calls.push("neu"); },
    openSession: async (id) => { calls.push(`öffnen ${id}`); },
    setMode: (mode) => { calls.push(mode); },
    setReasoning: (value) => { calls.push(value); },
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
```

**Schritt 2.** Neue Datei `proletariallm/src/client/web/hub.ts` mit dieser Schnittstelle:
```ts
export interface HubDeps {
  services: ToolServices;
  /** ein Auftrag bis zum Ende, inklusive Speichern */
  runTurn(text: string): Promise<void>;
  items(): UiItem[];
  status(): UiStatus;
  newSession(): Promise<void>;
  openSession(id: string): Promise<void>;
  setMode(mode: PermissionMode): void;
  setReasoning(value: "on" | "off"): void;
  sessions(): Promise<SessionSummary[]>;
  info(): UiInfo;
}
```
```text
class UiHub
    constructor(deps: HubDeps)     Startzustand: emptyState(deps.status()) mit items: deps.items().
                                   Setzt deps.services.askPermission und deps.services.askUser.
    readonly events: AgentEventSink    onText, onReasoning, onNotice (level "info"), onToolStart,
                                       onToolEnd (danach zusätzlich ein todos-Ereignis)
    snapshot(): UiState
    subscribe(listener: (event: UiEvent) => void): () => void
    handle(message: ClientMessage): Promise<void>
    sessions(): Promise<SessionSummary[]>        reicht an deps weiter
    info(): UiInfo                               reicht an deps weiter

Jedes Ereignis läuft durch applyEvent und geht dann an alle Zuhörer.
send    Arbeitet der Agent schon: throw new Error("Der Agent arbeitet noch."). Leeren Text ignorieren.
        Neuer AbortController, deps.services.signal setzen. Reihenfolge der Ereignisse: turn_start, user, dann
        deps.runTurn OHNE await in handle, am Ende immer todos, status, turn_end. Fehler → notice mit level "error".
stop    AbortController auslösen und offene Rückfrage mit "no" beantworten.
answer  nur, wenn die id zur offenen Frage passt; danach Ereignis question mit null.
        permission: "once" erlaubt, "always" erlaubt das Werkzeug für die Sitzung (nur bei canAlways), sonst abgelehnt.
        canAlways ist false, wenn der Grund "Guard" enthält. Solche Fragen kommen auch nach "immer" erneut.
new_session, open_session, set_mode, set_reasoning
        new_session und open_session wie send gesperrt, solange der Agent arbeitet; beide vergessen "immer"-Freigaben
        und schicken danach reset. set_mode und set_reasoning schicken danach status.
```

## Prüfung
Alle Tests in `hub.test.ts` sind grün.

```bash
git add proletariallm/test/ui/hub.test.ts proletariallm/src/client/web/hub.ts
git commit -m "feat(ui): Vermittler zwischen Agent und Oberfläche"
```

# T05 – Server mit Zugriffsschutz

**Schritt 1.** Neue Datei `proletariallm/test/ui/server.test.ts`:
```ts
import { afterEach, describe, expect, test } from "bun:test";
import { startUiServer, type UiBackend } from "@/client/web/server";
import type { ClientMessage, UiEvent } from "@/client/web/state";

let stop: (() => void) | undefined;
afterEach(() => { stop?.(); stop = undefined; });

function start() {
  const received: ClientMessage[] = [];
  const listeners = new Set<(event: UiEvent) => void>();
  const backend = {
    snapshot: () => ({ items: [] }),
    subscribe: (fn: (event: UiEvent) => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
    handle: async (message: ClientMessage) => { received.push(message); },
    sessions: async () => [],
    info: () => ({ tools: 3 })
  } as unknown as UiBackend;
  const ui = startUiServer(backend, { port: 0, key: "geheim" });
  stop = ui.stop;
  const base = `http://127.0.0.1:${ui.port}`;
  return { ui, base, received, listeners, cookie: `plm_${ui.port}=geheim` };
}
const connect = (port: number, headers: Record<string, string>) => new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers } as never);
const outcome = (socket: WebSocket) => new Promise<string>((done) => { socket.onmessage = (e) => done(String(e.data)); socket.onerror = () => done("abgelehnt"); });

describe("Zugriff auf die Oberfläche", () => {
  test("ohne Schlüssel gibt es weder Daten noch Verbindung", async () => {
    const { ui, base } = start();
    expect((await fetch(`${base}/api/info`)).status).toBe(401);
    expect((await fetch(`${base}/auth?key=falsch`)).status).toBe(401);
    expect(await outcome(connect(ui.port, { origin: base }))).toBe("abgelehnt");
  });
  test("der Schlüssel aus der Adresse wird zum Cookie, danach steht er nicht mehr in der Adresse", async () => {
    const { ui, base, cookie } = start();
    const response = await fetch(ui.url, { redirect: "manual" });
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/");
    expect(response.headers.get("set-cookie")).toContain(`${cookie}; HttpOnly; SameSite=Strict`);
    expect(await (await fetch(`${base}/api/info`, { headers: { cookie } })).json()).toEqual({ tools: 3 });
  });
  test("eine fremde Webseite kommt auch mit Cookie nicht herein", async () => {
    const { ui, base, cookie } = start();
    expect((await fetch(`${base}/api/info`, { headers: { cookie, origin: "http://boese.example" } })).status).toBe(403);
    expect((await fetch(`${base}/api/info`, { headers: { cookie, host: "boese.example" } })).status).toBe(403);
    expect(await outcome(connect(ui.port, { cookie, origin: "http://boese.example" }))).toBe("abgelehnt");
    expect(await outcome(connect(ui.port, { cookie }))).toBe("abgelehnt");
  });
  test("angemeldet: erst der ganze Stand, dann Ereignisse; Nachrichten kommen an", async () => {
    const { ui, base, cookie, received, listeners } = start();
    const socket = connect(ui.port, { cookie, origin: base });
    expect(JSON.parse(await outcome(socket))).toEqual({ type: "reset", state: { items: [] } });
    const next = outcome(socket);
    for (const fn of listeners) fn({ type: "notice", level: "info", text: "hallo" } as UiEvent);
    expect(JSON.parse(await next).text).toBe("hallo");
    socket.send(JSON.stringify({ type: "stop" }));
    await Bun.sleep(50);
    expect(received).toEqual([{ type: "stop" }]);
    socket.close();
    await Bun.sleep(50);
    expect(listeners.size).toBe(0);
  });
  test("die Startseite wird samt Skript ausgeliefert", async () => {
    const { base } = start();
    const html = await (await fetch(base)).text();
    const script = /src="([^"]+)"/.exec(html)![1];
    expect((await fetch(new URL(script, base))).status).toBe(200);
  });
});
```

**Schritt 2.** Neue Datei `proletariallm/src/client/web/ui/index.html`:
```html
<!doctype html>
<html lang="de">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>ProletariaLLM</title>
    <link rel="stylesheet" href="./styles.css" />
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="./main.tsx"></script>
  </body>
</html>
```

**Schritt 3.** Neue Datei `proletariallm/src/client/web/ui/main.tsx` als Platzhalter bis T07: Sie rendert mit `createRoot` in `#root` den Text „ProletariaLLM“. Neue Datei `proletariallm/src/client/web/ui/styles.css` beginnt mit:
```css
:root {
  color-scheme: light dark;
  --bg: light-dark(#fbfbfa, #161616);
  --surface: light-dark(#ffffff, #1e1e1e);
  --raised: light-dark(#f3f3f1, #272727);
  --line: light-dark(#e6e5e2, #303030);
  --text: light-dark(#1c1c1b, #ececea);
  --muted: light-dark(#6a6965, #a09f9a);
  --accent: light-dark(#b3352f, #e5746c);
  --ok: light-dark(#2f7a4d, #6fbf8b);
  --add: light-dark(#e6f4ea, #1d3325);
  --del: light-dark(#fbe9e7, #3b2220);
  --radius: 10px;
  --mono: "Cascadia Code", Consolas, monospace;
  font: 15px/1.6 system-ui, "Segoe UI", sans-serif;
}
```

**Schritt 4.** Neue Datei `proletariallm/src/client/web/server.ts`:
```ts
import page from "./ui/index.html";
import type { ClientMessage, SessionSummary, UiEvent, UiInfo, UiState } from "./state";

export interface UiBackend {
  snapshot(): UiState;
  subscribe(listener: (event: UiEvent) => void): () => void;
  handle(message: ClientMessage): Promise<void>;
  sessions(): Promise<SessionSummary[]>;
  info(): UiInfo;
}

interface SocketData { unsubscribe?: () => void }

/** Wer hier hereinkommt, kann Befehle auf dem Rechner ausführen lassen: nur dieser Rechner, nur mit Schlüssel, nie von fremden Seiten aus. */
export function startUiServer(backend: UiBackend, options: { port?: number; key?: string } = {}) {
  const key = options.key ?? crypto.randomUUID();
  const server = Bun.serve<SocketData, string>({
    port: options.port ?? 4747,
    hostname: "127.0.0.1",
    development: false,
    routes: { "/": page },
    async fetch(request, self) {
      const url = new URL(request.url);
      const host = request.headers.get("host") ?? "";
      const cookieName = `plm_${self.port}`;
      if (host !== `127.0.0.1:${self.port}` && host !== `localhost:${self.port}`) return new Response("Falscher Host", { status: 403 });
      if (url.pathname === "/auth") {
        if (url.searchParams.get("key") !== key) return new Response("Schlüssel ungültig. Oberfläche neu mit proletaria --ui öffnen.", { status: 401 });
        return new Response(null, { status: 303, headers: { location: "/", "set-cookie": `${cookieName}=${key}; HttpOnly; SameSite=Strict; Path=/` } });
      }
      const cookies = (request.headers.get("cookie") ?? "").split(/;\s*/);
      if (!cookies.includes(`${cookieName}=${key}`)) return new Response("Nicht angemeldet", { status: 401 });
      const origin = request.headers.get("origin");
      if (origin ? origin !== `http://${host}` : url.pathname === "/ws") return new Response("Fremde Herkunft", { status: 403 });
      if (url.pathname === "/ws") return self.upgrade(request, { data: {} }) ? undefined : new Response("WebSocket erwartet", { status: 400 });
      if (request.method === "GET" && url.pathname === "/api/sessions") return Response.json(await backend.sessions());
      if (request.method === "GET" && url.pathname === "/api/info") return Response.json(backend.info());
      return new Response("Nicht gefunden", { status: 404 });
    },
    websocket: {
      idleTimeout: 0,
      open(socket) {
        socket.send(JSON.stringify({ type: "reset", state: backend.snapshot() }));
        socket.data.unsubscribe = backend.subscribe((event) => socket.send(JSON.stringify(event)));
      },
      async message(socket, raw) {
        try { await backend.handle(JSON.parse(String(raw)) as ClientMessage); }
        catch (error) { socket.send(JSON.stringify({ type: "notice", level: "error", text: error instanceof Error ? error.message : String(error) })); }
      },
      close(socket) { socket.data.unsubscribe?.(); }
    }
  });
  return { url: `http://127.0.0.1:${server.port}/auth?key=${key}`, port: server.port!, key, stop: () => server.stop(true) };
}
```

## Prüfung
Alle Tests in `server.test.ts` sind grün.

```bash
git add proletariallm/test/ui/server.test.ts proletariallm/src/client/web/server.ts proletariallm/src/client/web/ui
git commit -m "feat(ui): lokaler Server mit Zugriffsschutz"
```

# T06 – Antworten sicher darstellen

**Schritt 1.** Neue Datei `proletariallm/test/ui/markdown.test.tsx`:
```tsx
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Markdown } from "@/client/web/ui/Markdown";

const html = (text: string) => renderToStaticMarkup(<Markdown text={text} />);

test("Text, Listen, Code und Tabellen", () => {
  expect(html("**fett** und `a < b`")).toContain("<strong>fett</strong> und <code>a &lt; b</code>");
  expect(html("- eins\n- zwei")).toContain("<li>zwei</li>");
  expect(html("```ts\nconst a = 1;\n```")).toContain("<pre><code>const a = 1;</code></pre>");
  expect(html("| a | b |\n|---|---|\n| 1 | 2 |")).toContain("<td>2</td>");
});
test("HTML und gefährliche Links vom Modell werden nur als Text gezeigt", () => {
  expect(html("<img src=x onerror=alert(1)>")).not.toContain("<img");
  expect(html("Text <script>alert(1)</script>")).not.toContain("<script");
  expect(html("[klick](javascript:alert(1))")).not.toContain("href");
  expect(html("[ok](https://example.org)")).toContain('href="https://example.org"');
});
test("halb angekommener Code stört nicht", () => {
  expect(html("Hier:\n```ts\nconst a")).toContain("const a");
});
```

**Schritt 2.** Neue Datei `proletariallm/src/client/web/ui/Markdown.tsx`:
```tsx
import { Fragment, type ReactNode } from "react";
import { marked, type Token, type Tokens } from "marked";

/** Baut React-Elemente statt HTML: Was das Modell an HTML schreibt, erscheint als Text und wird nie ausgeführt. */
export function Markdown({ text }: { text: string }) {
  return <div className="md">{blocks(marked.lexer(text))}</div>;
}

const plain = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");

function blocks(tokens: Token[] = []): ReactNode[] {
  return tokens.map((token, i) => <Fragment key={i}>{render(token)}</Fragment>);
}

function render(token: Token): ReactNode {
  const children = () => blocks((token as { tokens?: Token[] }).tokens);
  switch (token.type) {
    case "space": case "def": return null;
    case "paragraph": return <p>{children()}</p>;
    case "heading": return <h3>{children()}</h3>;
    case "strong": return <strong>{children()}</strong>;
    case "em": return <em>{children()}</em>;
    case "del": return <del>{children()}</del>;
    case "br": return <br />;
    case "hr": return <hr />;
    case "blockquote": return <blockquote>{children()}</blockquote>;
    case "codespan": return <code>{plain((token as Tokens.Codespan).text)}</code>;
    case "code": return <pre><code>{(token as Tokens.Code).text}</code></pre>;
    case "link": {
      const { href } = token as Tokens.Link;
      return /^https?:\/\//i.test(href) ? <a href={href} target="_blank" rel="noreferrer">{children()}</a> : <>{children()}</>;
    }
    case "list": {
      const list = token as Tokens.List;
      const items = list.items.map((item, i) => <li key={i}>{blocks(item.tokens)}</li>);
      return list.ordered ? <ol start={Number(list.start) || 1}>{items}</ol> : <ul>{items}</ul>;
    }
    case "table": {
      const table = token as Tokens.Table;
      return (
        <table>
          <thead><tr>{table.header.map((cell, i) => <th key={i}>{blocks(cell.tokens)}</th>)}</tr></thead>
          <tbody>{table.rows.map((row, r) => <tr key={r}>{row.map((cell, c) => <td key={c}>{blocks(cell.tokens)}</td>)}</tr>)}</tbody>
        </table>
      );
    }
    case "text": return (token as Tokens.Text).tokens ? children() : plain((token as Tokens.Text).text);
    default: return plain("text" in token ? String(token.text) : token.raw);
  }
}
```

## Prüfung
Alle Tests in `markdown.test.tsx` sind grün.

```bash
git add proletariallm/test/ui/markdown.test.tsx proletariallm/src/client/web/ui/Markdown.tsx
git commit -m "feat(ui): Antworten ohne HTML-Ausführung darstellen"
```

# T07 – Chat, Arbeitsschritte und Rückfragen

**Schritt 1.** Neue Datei `proletariallm/test/ui/chat.test.tsx`:
```tsx
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { applyEvent, emptyState, type UiEvent } from "@/client/web/state";
import { Chat } from "@/client/web/ui/Chat";
import { diffLines } from "@/client/web/ui/Diff";

const html = (...events: UiEvent[]) => renderToStaticMarkup(<Chat state={events.reduce(applyEvent, emptyState())} send={() => undefined} />);

test("leer: ein ruhiger Anfang mit Eingabefeld", () => {
  const page = html();
  expect(page).toContain("Was soll ich bauen?");
  expect(page).toContain("<textarea");
});
test("Schritte sind zugeklappt und nennen ihren Stand auch in Worten", () => {
  const page = html({ type: "tool_start", name: "bash", input: { command: "npm test" } }, { type: "tool_end", status: "failed", output: "kaputt" });
  expect(page).toContain("<details");
  expect(page).not.toContain("<details open");
  expect(page).toContain("npm test");
  expect(page).toContain("fehlgeschlagen");
});
test("Senden wird zu Anhalten, solange der Agent arbeitet", () => {
  expect(html()).toContain('aria-label="Senden"');
  expect(html({ type: "turn_start" })).toContain('aria-label="Anhalten"');
});
test("Rückfrage zeigt Befehl und Grund, „Immer“ nur wenn erlaubt", () => {
  const ask = (canAlways: boolean) => html({ type: "question", question: { id: "1", kind: "permission", toolName: "bash", detail: "npm test", reason: "Shell-Befehl", canAlways } });
  expect(ask(true)).toContain("Shell-Befehl");
  expect(ask(true)).toContain("Immer in dieser Sitzung");
  expect(ask(false)).not.toContain("Immer in dieser Sitzung");
  expect(ask(false)).toContain("Ablehnen");
});
test("Vergleich zeigt nur, was sich geändert hat", () => {
  expect(diffLines("a\nb\nc", "a\nX\nc")).toEqual([
    { kind: "same", text: "a" }, { kind: "del", text: "b" }, { kind: "add", text: "X" }, { kind: "same", text: "c" }
  ]);
  expect(diffLines("", "neu")).toEqual([{ kind: "add", text: "neu" }]);
});
```

**Schritt 2.** Neue Dateien unter `proletariallm/src/client/web/ui/`:
```text
Diff.tsx       diffLines(before: string, after: string): Array<{ kind: "same" | "add" | "del"; text: string }>
                   gleicher Anfang und gleiches Ende werden "same", die Mitte erst alle "del", dann alle "add";
                   "" ergibt keine Zeile
               Diff({ edit }: { edit: FileEdit })         Dateiname, +n −n, Zeilen mit Farben --add und --del und den
                                                          Zeichen + und −
ToolStep.tsx   ToolStep({ item })                         <details> mit Zeichen, Werkzeugname, Kurzfassung, Stand in
                                                          Worten: läuft, fertig, fehlgeschlagen, blockiert. Innen Diff
                                                          für jede Änderung, sonst Ausgabe in <pre>
QuestionCard.tsx  QuestionCard({ question, send })        permission: „bash möchte ausführen“, Befehl in <pre>, Grund,
                                                          Knöpfe Erlauben (value "once"), Immer in dieser Sitzung
                                                          ("always"), Ablehnen ("no").
                                                          question: Text, ein Knopf je Option, dazu ein freies Feld
Composer.tsx   Composer({ running, send })                <textarea>, wächst bis 10 Zeilen. Enter sendet, Umschalt+Enter
                                                          neue Zeile, nicht während einer IME-Eingabe
Chat.tsx       Chat({ state, send }: { state: UiState; send: (message: ClientMessage) => void })
                                                          Einträge, offene Rückfrage, Composer. Antworten mit Markdown.
                                                          Denken zugeklappt in <details> „Gedanken“.
                                                          Rollt nur mit, wenn man schon unten ist
connection.ts  connect(onEvent: (event: UiEvent) => void, onOnline: (online: boolean) => void): (message: ClientMessage) => void
                                                          WebSocket auf /ws, neu verbinden nach 1, 2, 4, höchstens 8 s
App.tsx        App()                                      useReducer(applyEvent, emptyState()), connect in useEffect,
                                                          Hinweis „Verbindung unterbrochen, verbinde neu …“, zeigt Chat
main.tsx       rendert <App />
```

**Schritt 3.** `styles.css` ergänzen, Farben nur über die Variablen:
```text
Lesespalte höchstens 760 px, mittig. Nutzertext in --raised rechtsbündig mit --radius, Antworten ohne Kasten.
Arbeitsschritte eine Zeile, --muted, 13 px, Abstand 4 px. Eingabefeld unten fest, --surface mit --line.
Akzentfarbe nur für Senden, Fokusring und laufende Schritte. Lange Zeilen in <pre> rollen im Kasten.
```

## Prüfung
Alle Tests in `chat.test.tsx` sind grün.

```bash
git add proletariallm/test/ui/chat.test.tsx proletariallm/src/client/web/ui
git commit -m "feat(ui): Chat mit Arbeitsschritten und Rückfragen"
```

# T08 – Start mit proletaria --ui

**Schritt 1.** Neue Datei `proletariallm/test/ui/start.test.ts`:
```ts
import { expect, test } from "bun:test";
import { parseCliArgs } from "@/client/cli/args";
import { startOnFreePort } from "@/client/web";
import { resolvePrompt } from "@/core/app/commands";

test("--ui wird erkannt und ist sonst aus", () => {
  expect(parseCliArgs(["--ui"]).ui).toBe(true);
  expect(parseCliArgs([]).ui).toBe(false);
});
test("ist der Port belegt, wird der nächste genommen", () => {
  const tried: number[] = [];
  const port = startOnFreePort((p) => { tried.push(p); if (p < 4749) throw Object.assign(new Error("belegt"), { code: "EADDRINUSE" }); return p; });
  expect(port).toBe(4749);
  expect(tried).toEqual([4747, 4748, 4749]);
  expect(() => startOnFreePort(() => { throw new Error("anderer Fehler"); })).toThrow("anderer Fehler");
});
test("Befehle und Skills werden wie im Terminal aufgelöst", async () => {
  const runtime = {
    commands: [{ name: "test", body: "Teste $ARGUMENTS" }],
    services: { skills: { load: async (name: string) => (name === "pdf" ? { summary: { name: "pdf" }, body: "" } : undefined) } }
  } as unknown as Parameters<typeof resolvePrompt>[0];
  expect(await resolvePrompt(runtime, "ganz normal")).toBe("ganz normal");
  expect(await resolvePrompt(runtime, "/test alles")).toBe("Teste alles");
  expect(await resolvePrompt(runtime, "/pdf bau eins")).toContain("Skill pdf");
  await expect(resolvePrompt(runtime, "/gibtsnicht")).rejects.toThrow("Unbekannter Befehl /gibtsnicht");
});
```

**Schritt 2.** Umsetzen:
```text
src/core/app/commands.ts   resolvePrompt(runtime: Pick<AppRuntime, "commands" | "services">, raw: string): Promise<string>
                           die Logik aus dem default-Zweig von repl.ts herausziehen; repl.ts nutzt danach diese Funktion
                           und zeigt ihren Fehler mit dem Zusatz " /help" an
src/client/cli/args.ts     CliArgs.ui: boolean, "--ui", Zeile in formatHelpText
src/client/web/index.ts    startOnFreePort<T>(start: (port: number) => T): T
                               ab 4747 höchstens 20 Ports, weiter nur bei code "EADDRINUSE"
                           runUi(runtime: AppRuntime): Promise<void>
                               baut HubDeps, startet startUiServer mit startOnFreePort, gibt die Adresse aus, öffnet den
                               Browser und wartet bis Strg+C
src/core/app/boot.ts       bei args.ui statt startRepl: printRuntimeSummary, dann runUi
HubDeps aus der Runtime    runTurn: resolvePrompt, createEngineForRuntime(runtime, hub.events) je Auftrag, danach
                               checkpointRuntime, auch bei Fehlern
                           items: itemsFromMessages(sessionStore)
                           newSession: wie /clear im Terminal, zusätzlich currentSessionId im appStore setzen und speichern
                           openSession: id muss in listSessions(cwd) vorkommen, sonst Fehler „Sitzung nicht gefunden“; laden,
                               setzen, readFiles leeren, todos leeren
                           status.contextPercent: services.promptTokens / (runtime.contextTokens ?? 8192), gerundet
                           info: Namen und Kurzbeschreibungen aus runtime, MCP-Fehler mit error: true
Browser öffnen             Windows: cmd /c start "" "<adresse>"; macOS: open; sonst xdg-open. Klappt es nicht, reicht die
                           ausgegebene Adresse
```

## Prüfung
Alle Tests in `start.test.ts` sind grün.

```bash
git add proletariallm/test/ui/start.test.ts proletariallm/src/core/app/commands.ts proletariallm/src/core/app/boot.ts proletariallm/src/client/cli/args.ts proletariallm/src/client/cli/repl.ts proletariallm/src/client/web/index.ts
git commit -m "feat(ui): Start mit proletaria --ui"
```

# T09 – Sitzungen, Seitenleiste, Einstellungen und Suche

**Schritt 1.** Neue Datei `proletariallm/test/ui/shell.test.tsx`:
```tsx
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { applyEvent, emptyState, type UiEvent, type UiInfo } from "@/client/web/state";
import { Inspector } from "@/client/web/ui/Inspector";
import { matches, type PaletteEntry } from "@/client/web/ui/Palette";
import { Settings } from "@/client/web/ui/Settings";
import { Sidebar } from "@/client/web/ui/Sidebar";

const state = (...events: UiEvent[]) => events.reduce(applyEvent, emptyState());
const info: UiInfo = {
  skills: [{ name: "pdf", detail: "PDFs bauen" }], commands: [], agents: [], tools: [{ name: "bash", detail: "high" }], plugins: [],
  mcp: [{ name: "anti-ki", detail: "nicht erreichbar", error: true }], hooks: 4, guard: true
};

test("Seitenleiste: Bereiche und Sitzungen, die offene ist markiert", () => {
  const sessions = [{ id: "a", title: "Einheit u25", updatedAt: new Date().toISOString(), messages: 3 }];
  const page = renderToStaticMarkup(<Sidebar view="agent" current="a" sessions={sessions} running={false} onView={() => undefined} send={() => undefined} />);
  expect(page).toContain("Neue Sitzung");
  expect(page).toContain("Einstellungen");
  expect(page).toContain("Heute");
  expect(page).toMatch(/aria-current="true"[^>]*>[^<]*Einheit u25/);
});
test("rechte Spalte: jede Datei einmal, fehlgeschlagene Änderungen zählen nicht", () => {
  const edit = (path: string, status: "completed" | "failed"): UiEvent[] => [
    { type: "tool_start", name: "edit", input: { file_path: path, old_string: "a", new_string: "b" } }, { type: "tool_end", status, output: "" }
  ];
  const page = renderToStaticMarkup(<Inspector state={state(...edit("eins.ts", "completed"), ...edit("eins.ts", "completed"), ...edit("zwei.ts", "failed"), { type: "todos", todos: [{ content: "Prüfen", status: "in_progress" }] })} />);
  expect(page.split("eins.ts")).toHaveLength(2);
  expect(page).not.toContain("zwei.ts");
  expect(page).toContain("Prüfen");
});
test("Einstellungen zeigen alles und nennen Fehler beim Namen", () => {
  const page = renderToStaticMarkup(<Settings info={info} status={emptyState().status} send={() => undefined} />);
  for (const text of ["Modell", "Rechte", "Denken", "Skills", "pdf", "MCP", "nicht erreichbar", "Hooks", "Werkzeuge"]) expect(page).toContain(text);
});
test("Suche findet Wortteile in beliebiger Reihenfolge", () => {
  const entries: PaletteEntry[] = [{ id: "1", label: "Neue Sitzung", hint: "" }, { id: "2", label: "/pdf", hint: "PDFs bauen" }];
  expect(matches(entries, "bau pdf").map((e) => e.id)).toEqual(["2"]);
  expect(matches(entries, "")).toHaveLength(2);
});
```

**Schritt 2.** Neue Dateien unter `proletariallm/src/client/web/ui/`:
```text
Sidebar.tsx    Sidebar({ view, current, sessions, running, onView, send })     view: "agent" | "settings"
                   Bereiche Agent und Einstellungen, „Neue Sitzung“, Sitzungen gruppiert nach Heute, Gestern, Früher.
                   Offene Sitzung mit aria-current="true". Während der Agent arbeitet, sind Wechsel gesperrt
Inspector.tsx  Inspector({ state })     Abschnitte Änderungen (je Datei eine Zeile, aufklappbar; der Dateiname steht nur in
                   dieser Zeile, innen nur die Diff-Zeilen), Aufgaben, Kontext als schmaler Balken mit Prozentzahl.
                   Leere Abschnitte fehlen
Settings.tsx   Settings({ info, status, send })
                   Modell (nur Anzeige), Rechte (Auswahl: Nachfragen, Änderungen erlauben, Nur planen, Nie nachfragen,
                   Alles erlauben; die letzte mit Warnung und eigener Bestätigung), Denken an/aus, dann Listen für Skills
                   (mit Suchfeld), Befehle, Subagenten, Werkzeuge, Plugins, MCP, Hooks
Palette.tsx    interface PaletteEntry { id: string; label: string; hint: string; run?: () => void }
               matches(entries: PaletteEntry[], query: string): PaletteEntry[]     alle Wörter, ohne Groß/Klein, in label + hint
               Palette({ entries, onClose })     <dialog>, Pfeiltasten, Enter, Esc
App.tsx        dreispaltig: Sidebar 240 px, Inhalt, Inspector 300 px. Strg+K öffnet Palette mit Bereichen, Sitzungen,
               Befehlen und Skills (Skill wählen setzt "/name " ins Eingabefeld). Sitzungen und Info mit fetch von
               /api/sessions und /api/info, Sitzungen nach jedem turn_end und reset neu laden
Composer.tsx   zeigt unten klein Modell und Rechte-Modus
```

**Schritt 3.** `styles.css`: Spalten durch `--line` getrennt. Unter 1100 px Inspector hinter einem Knopf, unter 720 px auch die Seitenleiste. `:focus-visible` mit Akzentfarbe. Übergänge höchstens 150 ms, bei `prefers-reduced-motion: reduce` keine.

## Prüfung
Alle Tests unter `test/ui` sind grün.

```bash
git add proletariallm/test/ui/shell.test.tsx proletariallm/src/client/web/ui
git commit -m "feat(ui): Seitenleiste, Einstellungen und Suche"
```

---

## Abnahme (macht Claude)
1. Alle Tests des Projekts: außer den 5 bekannten Altfehlern unter Windows ist alles grün.
2. Im Browser mit dem echten Modell: Datei anlegen lassen, Befehl erlauben, Befehl ablehnen, mitten im Lauf neu laden, anhalten, alte Sitzung öffnen.
3. Hell, dunkel, 1440, 1000 und 400 px breit ansehen und Abstände, Farben und Texte nachziehen.
4. Neutrale Bildschirmfotos für die README, ohne persönliche Daten.
