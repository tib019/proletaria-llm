import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { ProjectSummary, SessionSummary } from "@/client/web/state";
import { Menu, placeMenu } from "@/client/web/ui/Menu";
import { branchGroups, Sessions } from "@/client/web/ui/Sessions";

const chat = (id: string, branch?: string): SessionSummary => ({ id, title: `Chat ${id}`, updatedAt: "2026-01-01T00:00:00.000Z", messages: 1, ...(branch ? { branch } : {}) });
const here: ProjectSummary = { folder: "C:\\arbeit\\hier", branch: "feat/x", sessions: [chat("alt"), chat("m", "main"), chat("f", "feat/x")] };
const page = (projects: ProjectSummary[], running = false) => renderToStaticMarkup(<Sessions projects={projects} open="C:\arbeit\hier" current="f" running={running} send={() => undefined} onOpen={() => undefined} />);

test("Gruppen: ausgecheckter Branch zuerst, Ohne Branch zuletzt", () => {
  expect(branchGroups(here).map(([name, chats]) => [name, chats.map((s) => s.id)])).toEqual([["feat/x", ["f"]], ["main", ["m"]], ["Ohne Branch", ["alt"]]]);
});

test("Ansicht: Projekt, darunter Branch, darunter Chat mit Mehr-Knopf", () => {
  const html = page([here]);
  const order = ["hier", "feat/x", "Chat f", "main", "Chat m", "Ohne Branch", "Chat alt"].map((text) => html.indexOf(`>${text}<`));
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(order[0]).toBeGreaterThan(-1);
  for (const id of ["f", "m", "alt"]) expect(html).toContain(`aria-label="Mehr zu Chat ${id}"`);
  expect(html).toMatch(/aria-current="true"[^>]*>Chat f</);
});

test("ohne Git keine Zwischenüberschrift", () => {
  const html = page([{ folder: here.folder, sessions: [chat("a"), chat("b")] }]);
  expect(html).not.toContain("Ohne Branch");
  expect(html).not.toContain("branch-name");
  expect(html).toContain(">Chat a<");
});

test("fremde Projekte sind zugeklappt", () => {
  const html = page([here, { folder: "C:\\arbeit\\fremd", sessions: [chat("z")] }]);
  expect(html).toMatch(/aria-expanded="false"[^>]*title="C:\\arbeit\\fremd"/);
  expect(html).not.toContain("Chat z");
});

test("Menü liegt als Popover über der Seite", () => {
  const html = renderToStaticMarkup(<Menu label="Test" onClose={() => undefined}><button role="menuitem">x</button></Menu>);
  expect(html).toMatch(/popover="manual"[^>]*role="menu"/);
});

test("Menü: nach unten, am unteren Rand nach oben, nie über den Fensterrand", () => {
  const view = { width: 1200, height: 800 };
  const row = { top: 0, bottom: 30, left: 12, right: 236 };
  const more = (top: number) => ({ top, bottom: top + 34, left: 202, right: 236 });
  const size = { width: 200, height: 100 };
  expect(placeMenu(more(100), row, size, view)).toMatchObject({ top: 138, left: 36 });
  // Letzter Chat: unten ist kein Platz
  expect(placeMenu(more(760), row, size, view)).toMatchObject({ top: 656, left: 36 });
  // Ein Knopf links in seiner Zeile klappt nach rechts auf
  expect(placeMenu({ top: 700, bottom: 734, left: 300, right: 334 }, { top: 0, bottom: 0, left: 300, right: 900 }, size, view)).toMatchObject({ top: 596, left: 300 });
  // Zu hoch für beide Richtungen: es rollt
  expect(placeMenu(more(300), row, { width: 200, height: 2000 }, view)).toMatchObject({ top: 338, maxHeight: 454 });
  expect(placeMenu(more(100), row, size, { width: 220, height: 800 }).left).toBe(12);
});
