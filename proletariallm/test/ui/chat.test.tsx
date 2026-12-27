import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { applyEvent, emptyState, type UiEvent } from "@/client/web/state";
import { Chat } from "@/client/web/ui/Chat";
import { diffLines } from "@/client/web/ui/Diff";
import { elapsedLabel } from "@/client/web/ui/labels";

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
test("vor dem Schreiben zeigt die Rückfrage, was geschrieben wird", () => {
  const page = html(
    { type: "tool_start", name: "write", input: { file_path: "a.py", content: "print('Moin')" } },
    { type: "question", question: { id: "1", kind: "permission", toolName: "write", detail: "a.py", reason: "", canAlways: true } }
  );
  expect(page.slice(page.indexOf('class="question"'))).toContain("Moin");
});
test("die Rückfrage zeigt den Befehl unverändert, nur Dateipfade werden gekürzt", () => {
  const state = emptyState();
  state.status.cwd = "C:\\proj";
  const card = (toolName: string, detail: string) => renderToStaticMarkup(
    <Chat state={applyEvent(state, { type: "question", question: { id: "1", kind: "permission", toolName, detail, reason: "", canAlways: true } })} send={() => undefined} />);
  expect(card("bash", "C:\\proj\\tool.exe -replace \\d+")).toContain("C:\\proj\\tool.exe -replace \\d+");
  expect(card("write", "C:\\proj\\src\\a.ts")).toContain("<pre>src/a.ts</pre>");
});
test("auch im Verlauf bleibt der Befehl unverändert", () => {
  expect(html({ type: "tool_start", name: "bash", input: { command: "echo a\\b" } })).toContain("echo a\\b");
});
test("die Anzeige nennt Datei und Größe, solange das Modell sie schreibt", () => {
  const page = html({ type: "turn_start" }, { type: "tool_progress", name: "write", path: "C:\\p\\stil.css", chars: 8300 });
  expect(page).toContain("Schreibt stil.css");
  expect(page).toContain("8 KB");
  expect(page).not.toContain("nächsten Schritt");
  expect(html({ type: "turn_start" }, { type: "tool_progress", name: "write", chars: 1 })).toContain("Schreibt eine Datei");
});
test("ohne Meldung vom Server behauptet die Anzeige nicht, das Modell überlege nur", () => {
  expect(html({ type: "turn_start" })).toContain("Bereitet den nächsten Schritt vor");
});
test("die Uhr erscheint erst bei längeren Schritten", () => {
  expect([0, 4, 5, 59, 60, 102].map(elapsedLabel)).toEqual(["", "", "5 s", "59 s", "1:00 min", "1:42 min"]);
});
