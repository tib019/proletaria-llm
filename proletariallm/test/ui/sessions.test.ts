import { afterEach, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { FolderSwitch } from "@/client/desktop/app";
import { knownProjects, rememberFolder } from "@/client/desktop/system";
import { createUiHub } from "@/client/web";
import { listSessions } from "@/client/web/history";
import { deleteStoredSession, renameStoredSession } from "@/client/web/sessions";
import { currentBranch } from "@/core/context/git";
import { createAppRuntime, shutdownRuntime, type AppRuntime } from "@/core/app/runtime";
import { createPersistencePaths, LocalStateRepository } from "@/persistence/storage";
import { createUserTextMessage } from "@/shared/messages";
import { asSessionId } from "@/shared/types";
import { appendSessionMessage, createSessionState } from "@/state/session";
import { tempDir } from "../helpers";

const UPDATED = "2026-01-01T00:00:00.000Z";
const file = (cwd: string, id: string) => join(createPersistencePaths(cwd).sessionsDir, `${id}.json`);

async function save(cwd: string, name: string, text = "Frage") {
  const id = asSessionId(name);
  const session = appendSessionMessage(createSessionState(id, cwd), createUserTextMessage(id, text, { source: "user", visibility: "normal" }));
  const repository = new LocalStateRepository(createPersistencePaths(cwd));
  await repository.saveSessionState({ ...session, context: { ...session.context, lastUpdatedAt: UPDATED } });
}

/** Ein Ordner mit einem .git von Hand; git selbst wird nie gestartet. */
async function repo(head: string) {
  const cwd = await tempDir();
  await mkdir(join(cwd, ".git"));
  await writeFile(join(cwd, ".git", "HEAD"), head);
  return cwd;
}

test("Branch: mit Schrägstrich, losgelöst, Worktree, kein Repo", async () => {
  expect(await currentBranch(await repo("ref: refs/heads/feat/bedienung\n"))).toBe("feat/bedienung");
  expect(await currentBranch(await repo("0123456789abcdef0123456789abcdef01234567\n"))).toBe("0123456");
  const main = await tempDir();
  const gitDir = join(main, "echt");
  await mkdir(gitDir);
  await writeFile(join(gitDir, "HEAD"), "ref: refs/heads/seite\r\n");
  for (const pointer of [gitDir, "../echt"]) {
    const tree = join(main, pointer === gitDir ? "absolut" : "relativ");
    await mkdir(join(tree, "tief"), { recursive: true });
    await writeFile(join(tree, ".git"), `gitdir: ${pointer}\r\n`);
    expect(await currentBranch(tree)).toBe("seite");
    expect(await currentBranch(join(tree, "tief"))).toBe("seite");
  }
  expect(await currentBranch(await tempDir())).toBeUndefined();
});

test("Umbenennen: Titel in der Liste, Datum bleibt, Unbrauchbares wird abgelehnt", async () => {
  const cwd = await tempDir();
  await save(cwd, "a");
  await renameStoredSession(cwd, "a", "  Neuer \n Name ");
  expect(await listSessions(cwd)).toMatchObject([{ id: "a", title: "Neuer Name", updatedAt: UPDATED }]);
  for (const bad of ["", "   ", "x".repeat(81)]) await expect(renameStoredSession(cwd, "a", bad)).rejects.toThrow("Der Name darf");
  expect((await listSessions(cwd))[0].title).toBe("Neuer Name");
});

test("Anhänge stehen nicht im Titel, außer es gibt nichts anderes", async () => {
  const cwd = await tempDir();
  await save(cwd, "a", "Prüf das\n\nAngehängt:\n- Ordner: C:\\x\n- Datei: .proletaria/anhaenge/a.md");
  await save(cwd, "b", "Angehängt:\n- Ordner: C:\\x");
  const titles = Object.fromEntries((await listSessions(cwd)).map((s) => [s.id, s.title]));
  expect(titles).toEqual({ a: "Prüf das", b: "Angehängt: - Ordner: C:\\x" });
});

test("Löschen: Datei weg, fremde Kennung löscht nichts", async () => {
  const cwd = await tempDir();
  await save(cwd, "a");
  await save(cwd, "b");
  const outside = join(cwd, "x.json");
  await writeFile(outside, "{}");
  await expect(deleteStoredSession(cwd, "../../x")).rejects.toThrow("Sitzung nicht gefunden");
  expect(existsSync(outside)).toBe(true);
  await deleteStoredSession(cwd, "a");
  expect(existsSync(file(cwd, "a"))).toBe(false);
  expect(existsSync(file(cwd, "b"))).toBe(true);
});

const runtimes: AppRuntime[] = [];
const apps: FolderSwitch[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.close();
  for (const runtime of runtimes.splice(0)) await shutdownRuntime(runtime);
});
const open = (cwd: string) => createAppRuntime(cwd, { providerId: "stub-local", fresh: true });
const idle = async (ui: { snapshot(): { running: boolean } }) => { for (let i = 0; i < 400 && ui.snapshot().running; i += 1) await Bun.sleep(10); expect(ui.snapshot().running).toBe(false); };

async function hubWithChat() {
  const cwd = await tempDir();
  const runtime = await open(cwd);
  runtimes.push(runtime);
  const hub = createUiHub(runtime);
  await hub.handle({ type: "send", text: "Hallo Agent" });
  await idle(hub);
  return { cwd, hub, id: hub.snapshot().status.sessionId };
}

test("der Name der offenen Sitzung überlebt den nächsten Auftrag", async () => {
  const { hub, id } = await hubWithChat();
  const before = (await hub.sessions())[0].updatedAt;
  await hub.handle({ type: "rename_session", id, title: "Mein Chat" });
  expect((await hub.sessions())[0]).toMatchObject({ title: "Mein Chat", updatedAt: before });
  await hub.handle({ type: "send", text: "weiter" });
  await idle(hub);
  expect((await hub.sessions())[0].title).toBe("Mein Chat");
}, 60_000);

test("die offene Sitzung löschen: eine neue ist offen, die alte Datei bleibt weg", async () => {
  const { cwd, hub, id } = await hubWithChat();
  await hub.handle({ type: "delete_session", id });
  expect(hub.snapshot().status.sessionId).not.toBe(id);
  expect(hub.snapshot().items).toEqual([]);
  await hub.handle({ type: "send", text: "neu" });
  await idle(hub);
  expect(existsSync(file(cwd, id))).toBe(false);
  await expect(hub.handle({ type: "delete_session", id: "../../x" })).rejects.toThrow("Sitzung nicht gefunden");
}, 60_000);

test("während eines Auftrags lässt sich die offene Sitzung nicht löschen", async () => {
  const { cwd, hub, id } = await hubWithChat();
  const turn = hub.handle({ type: "send", text: "noch einer" });
  await turn;
  expect(hub.snapshot().running).toBe(true);
  await expect(hub.handle({ type: "delete_session", id })).rejects.toThrow("arbeitet noch");
  await idle(hub);
  expect(existsSync(file(cwd, id))).toBe(true);
}, 60_000);

async function twoProjects() {
  const [here, other, unknown] = [await tempDir(), await tempDir(), await tempDir()];
  await save(other, "fremd", "aus dem anderen Projekt");
  await save(unknown, "geheim");
  const app = new FolderSwitch(await open(here), { open, close: shutdownRuntime, pick: async () => undefined, projects: async () => [here, other] });
  apps.push(app);
  return { app, here, other, unknown };
}

test("ein Chat aus einem bekannten Projekt öffnet Projekt und Chat", async () => {
  const { app, other } = await twoProjects();
  await app.handle({ type: "open_session", id: "fremd", folder: other });
  expect(app.snapshot().status).toMatchObject({ cwd: other, sessionId: "fremd" });
  expect(app.snapshot().items[0]).toMatchObject({ text: "aus dem anderen Projekt" });
}, 60_000);

test("Umbenennen und Löschen in anderem Projekt wechselt nicht; unbekannte Ordner bleiben unberührt", async () => {
  const { app, here, other, unknown } = await twoProjects();
  await app.handle({ type: "rename_session", id: "fremd", title: "Umbenannt", folder: other });
  expect((await app.projects()).find((p) => p.folder === other)?.sessions[0].title).toBe("Umbenannt");
  await app.handle({ type: "delete_session", id: "fremd", folder: other });
  expect(existsSync(file(other, "fremd"))).toBe(false);
  expect(app.snapshot().status.cwd).toBe(here);
  const refused = [
    { type: "open_session", id: "geheim", folder: unknown }, { type: "delete_session", id: "geheim", folder: unknown },
    { type: "rename_session", id: "geheim", title: "x", folder: unknown }, { type: "open_project", folder: unknown }
  ] as const;
  for (const message of refused) await expect(app.handle(message)).rejects.toThrow("nicht bekannt");
  expect(app.snapshot().status.cwd).toBe(here);
  expect(existsSync(file(unknown, "geheim"))).toBe(true);
}, 60_000);

test("ist das andere Projekt in einem anderen Programm offen, bleibt der Chat unberührt; sonst wird der Anspruch zurückgegeben", async () => {
  const [here, other] = [await tempDir(), await tempDir()];
  await save(other, "fremd");
  let taken = true;
  let released = 0;
  const hold = async () => (taken ? { url: "http://127.0.0.1:1/" } : { publish: async () => undefined, release: async () => { released += 1; } });
  const app = new FolderSwitch(await open(here), { open, close: shutdownRuntime, pick: async () => undefined, projects: async () => [here, other], hold });
  apps.push(app);
  await expect(app.handle({ type: "delete_session", id: "fremd", folder: other })).rejects.toThrow("anderen Fenster offen");
  await expect(app.handle({ type: "rename_session", id: "fremd", title: "x", folder: other })).rejects.toThrow("anderen Fenster offen");
  expect((await listSessions(other)).map((s) => s.title)).toEqual(["Frage"]);
  taken = false;
  await expect(app.handle({ type: "delete_session", id: "gibtsnicht", folder: other })).rejects.toThrow("Sitzung nicht gefunden");
  await app.handle({ type: "delete_session", id: "fremd", folder: other });
  expect(existsSync(file(other, "fremd"))).toBe(false);
  expect(released).toBe(2);
}, 60_000);

test("bekannte Projekte: altes Format, keine doppelten, nur vorhandene, höchstens 30", async () => {
  const base = await tempDir();
  const memory = join(base, "app.json");
  const dir = async (name: string) => { await mkdir(join(base, name), { recursive: true }); return join(base, name); };
  const [a, b] = [await dir("a"), await dir("b")];
  expect(await knownProjects(memory)).toEqual([]);
  await writeFile(memory, JSON.stringify({ folder: a }));
  expect(await knownProjects(memory)).toEqual([a]);
  await writeFile(memory, JSON.stringify({ folder: b, projects: [a, b, join(base, "fehlt"), 7] }));
  expect(await knownProjects(memory)).toEqual([b, a]);
  if (process.platform === "win32") {
    await rememberFolder(a.toUpperCase(), memory);
    expect(await knownProjects(memory)).toEqual([a.toUpperCase(), b]);
  }
  for (let i = 0; i < 32; i += 1) await rememberFolder(await dir(`p${i}`), memory);
  const known = await knownProjects(memory);
  expect(known).toHaveLength(30);
  expect(known[0]).toBe(join(base, "p31"));
});
