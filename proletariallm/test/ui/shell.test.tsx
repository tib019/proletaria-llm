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
  const projects = [{ folder: "/arbeit/einheit", sessions: [{ id: "a", title: "Einheit u25", updatedAt: new Date().toISOString(), messages: 3 }] }];
  const page = renderToStaticMarkup(<Sidebar view="agent" current="a" projects={projects} open="/arbeit/einheit" running={false} onView={() => undefined} send={() => undefined} />);
  expect(page).toContain("Neue Sitzung");
  expect(page).toContain("Einstellungen");
  expect(page).toContain("einheit");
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
