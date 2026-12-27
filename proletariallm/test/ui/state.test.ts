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
test("Kurzfassung der Aufgabenliste nennt Fortschritt statt JSON", () => {
  expect(summarize({ todos: [{ content: "eins", status: "completed" }, { content: "zwei", status: "in_progress" }] })).toBe("1 von 2 erledigt");
});
test("was gerade geschrieben wird, steht da bis der Aufruf startet oder der Lauf endet", () => {
  const writing: UiEvent = { type: "tool_progress", name: "write", path: "C:\\p\\stil.css", chars: 2048 };
  expect(run({ type: "turn_start" }, writing).writing).toEqual({ name: "write", path: "C:\\p\\stil.css", chars: 2048 });
  expect(run(writing).items).toEqual([]);
  for (const end of [{ type: "tool_start", name: "write", input: {} }, { type: "turn_end" }, { type: "notice", text: "neu", level: "info" }, { type: "text", text: "x" }] as UiEvent[]) {
    expect(run({ type: "turn_start" }, writing, end).writing).toBeUndefined();
  }
});
