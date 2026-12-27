import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { emptyState, type UiInfo, type UiStatus } from "@/client/web/state";
import { Chat } from "@/client/web/ui/Chat";
import { Composer, draftText } from "@/client/web/ui/Composer";
import { splitFiles, withAttachments } from "@/client/web/ui/images";
import { issuePrompt, PlusMenu, type PlusPage } from "@/client/web/ui/PlusMenu";

const none = () => undefined;
const status: UiStatus = { cwd: "C:/p", sessionId: "a", model: "stub-local/m", mode: "acceptEdits", reasoning: null, contextPercent: null };
const info: UiInfo = { skills: [], commands: [], agents: [], tools: [], plugins: [{ name: "ecc", detail: "1.0" }, { name: "pdf", detail: "" }], mcp: [], hooks: 0, guard: true, github: true, folders: true };
const menu = (change: Partial<UiInfo> = {}, page: PlusPage = "start") => renderToStaticMarkup(
  <PlusMenu info={{ ...info, ...change }} mode={status.mode} start={page} onClose={none} onFiles={none} onFolder={none} onIssue={none} onSearch={none} onSettings={none} onMode={none} />
);
const file = (name: string, type: string) => new File(["x"], name, { type });

test("Anhänge stehen als Block unter dem Text", () => {
  const two = [{ kind: "Datei" as const, path: ".proletaria/anhaenge/a.pdf" }, { kind: "Ordner" as const, path: "C:/x" }];
  expect(withAttachments("Lies das", [])).toBe("Lies das");
  expect(withAttachments("Lies das\n", two)).toBe("Lies das\n\nAngehängt:\n- Datei: .proletaria/anhaenge/a.pdf\n- Ordner: C:/x");
  expect(withAttachments("", two.slice(1))).toBe("Angehängt:\n- Ordner: C:/x");
});
test("ein zurückgegebener Text bekommt den Block nicht doppelt", () => {
  const a = { kind: "Datei" as const, path: "a" };
  const once = withAttachments("Lies", [a]);
  expect(withAttachments(once, [])).toBe(once);
  expect(withAttachments(once, [a, { kind: "Datei", path: "b" }])).toBe(`${once}\n- Datei: b`);
  expect(withAttachments("Angehängt:\n- Datei: a", [a])).toBe("Angehängt:\n- Datei: a");
});
test("Bilder bleiben Bilder, alles andere wird Datei", () => {
  const { images, others } = splitFiles([file("a.png", "image/png"), file("b.pdf", "application/pdf"), file("c.svg", "image/svg+xml")]);
  expect(images.map((f) => f.name)).toEqual(["a.png"]);
  expect(others.map((f) => f.name)).toEqual(["b.pdf", "c.svg"]);
});
test("ein Befehl aus der Suche behält den geschriebenen Text", () => {
  const draft = { text: "/pdf ", n: 1, keep: true as const };
  expect(draftText("", draft)).toBe("/pdf ");
  expect(draftText("mach was", draft)).toBe("/pdf mach was");
  expect(draftText("/alt mach was", draft)).toBe("/pdf mach was");
});
test("Agent: Plus statt Bildknopf; im Design bleibt der Bildknopf", () => {
  const agent = renderToStaticMarkup(<Composer running={false} send={none} status={status} info={info} />);
  expect(agent).toMatch(/aria-label="Hinzufügen"[^>]*aria-haspopup="menu"/);
  expect(agent).not.toContain("Bild anhängen");
  const design = renderToStaticMarkup(<Composer running={false} send={none} onSend={none} />);
  expect(design).toContain('aria-label="Bild anhängen"');
  expect(design).not.toContain("Hinzufügen");
  expect(renderToStaticMarkup(<Chat state={{ ...emptyState(status) }} send={none} info={info} />)).toContain('aria-label="Hinzufügen"');
});
test("Einträge: Ordner nur im Programm, Issues gesperrt mit Grund, Modus und Plugins rechts", () => {
  const html = menu();
  for (const text of ["Dateien oder Fotos hinzufügen", "Strg+U", "Ordner hinzufügen", "GitHub-Issue importieren", "Slash-Befehle", "Plugins", "Berechtigungsmodus", "Änderungen erlauben"]) expect(html).toContain(text);
  expect(html).not.toContain("disabled");
  expect(menu({ folders: false })).not.toContain("Ordner hinzufügen");
  expect(menu({ github: false })).toMatch(/<button[^>]*disabled[^>]*>.*GitHub-Issue importieren.*Kein GitHub-Repo/);
  expect(html).toContain('<span class="value">2</span>');
  expect(menu({ mcp: [{ name: "x", detail: "weg", error: true }] })).toContain("1 nicht verbunden");
});
test("zweite Seite: Plugins, Modi, Issues laden", () => {
  const plugins = menu({}, "plugins");
  for (const text of ["Zurück", "Hochladen und verwalten", "ecc", "pdf"]) expect(plugins).toContain(text);
  expect(menu({}, "mode")).toMatch(/aria-checked="true"[^>]*>(?:(?!<\/button>).)*Änderungen erlauben/);
  expect(menu({}, "issues")).toContain("Lädt");
});
test("der Verweis auf ein Issue", () => {
  expect(issuePrompt("a/b", { number: 7, title: "Absturz" })).toBe("Sieh dir das GitHub-Issue #7 in a/b an („Absturz“) und setze es um.");
});
