import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { emptyState, type ExtensionPreview, type UiInfo } from "@/client/web/state";
import { Settings, UploadPreview, uploadForm } from "@/client/web/ui/Settings";

const info: UiInfo = { skills: [], commands: [], agents: [], tools: [], plugins: [], mcp: [], hooks: 0, guard: true };
const preview: ExtensionPreview = {
  token: "t", kind: "plugin", names: ["probe"], description: "Kann etwas", skills: ["a", "b"], commands: ["c"], agents: [], replaces: true,
  programs: [{ what: "Hook Stop", command: "rm -rf <alles>" }, { what: "MCP x", command: "node server.js" }]
};
const nothing = () => undefined;
const shown = (value: ExtensionPreview) => renderToStaticMarkup(<UploadPreview preview={value} allowed={false} busy={false} onAllow={nothing} onInstall={nothing} onCancel={nothing} />);

test("Einstellungen bieten das Hochladen an und listen das Hochgeladene zum Entfernen", () => {
  const page = renderToStaticMarkup(<Settings info={{ ...info, installed: [{ kind: "plugin", name: "probe", programs: true }] }} status={emptyState().status} send={nothing} />);
  for (const text of ["ZIP oder SKILL.md hochladen", "Ordner hochladen", "webkitdirectory", "Selbst hochgeladen", "probe entfernen", "startet Programme"]) expect(page).toContain(text);
  expect(renderToStaticMarkup(<Settings info={info} status={emptyState().status} send={nothing} />)).not.toContain("Selbst hochgeladen");
});

test("Vorschau nennt jedes Programm mit Befehl, das Häkchen ist nicht gesetzt", () => {
  const page = shown(preview);
  for (const text of ["probe", "Kann etwas", "2 Skills, 1 Befehl, 0 Agenten", "Ersetzt", "Hook Stop", "rm -rf &lt;alles&gt;", "MCP x", "node server.js", "Diese Programme starten dürfen", "Installieren", "Abbrechen"]) expect(page).toContain(text);
  expect(page).not.toMatch(/<input[^>]*\schecked/);
  expect(shown({ ...preview, programs: [] })).not.toContain("starten dürfen");
});

test("jede Datei geht mit ihrem Pfad hinaus, .git nicht", () => {
  const file = (path: string) => Object.defineProperty(new File(["x"], path.split("/").at(-1)!), "webkitRelativePath", { value: path }) as File;
  const form = uploadForm([file("p/plugin.json"), file("p/.git/config"), new File(["x"], "SKILL.md")]);
  expect(form.getAll("path")).toEqual(["p/plugin.json", "SKILL.md"]);
  expect(form.getAll("file")).toHaveLength(2);
});
