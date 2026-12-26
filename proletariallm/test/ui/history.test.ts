import { expect, test } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { itemsFromMessages, listSessions } from "@/client/web/history";
import { createPersistencePaths, LocalStateRepository } from "@/persistence/storage";
import { createAssistantTurnMessage, createToolResultMessage, createUserMessage, createUserTextMessage } from "@/shared/messages";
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
test("eine Datei mit fremder Kennung oder ohne Datum wird übergangen, die anderen bleiben", async () => {
  const cwd = await tempDir();
  const paths = createPersistencePaths(cwd);
  const write = async (file: string, change: object) => {
    const session = appendSessionMessage(createSessionState(asSessionId(file), cwd), user("Frage"));
    await writeFile(join(paths.sessionsDir, `${file}.json`), JSON.stringify({ ...session, ...change }));
  };
  await mkdir(paths.sessionsDir, { recursive: true });
  await write("gut", {});
  await write("fremd", { id: "../../draussen" });
  await write("ohne-datum", { context: {} });
  expect((await listSessions(cwd)).map((s) => s.id)).toEqual(["gut"]);
});
test("eigene Bilder erscheinen wieder, Bilder aus Werkzeugen nicht als Nutzernachricht", () => {
  const image = { id: "x.png", name: "a.png", width: 1, height: 1 };
  const items = itemsFromMessages([createUserMessage(id, "", [image], { source: "user", visibility: "normal" }), createUserMessage(id, "[Bilder aus read: a.png]", [image], { source: "tool", visibility: "normal" })]);
  expect(items).toEqual([{ id: "1", kind: "user", text: "", images: [image] }]);
});
