import { createPersistencePaths, LocalStateRepository } from "@/persistence/storage";
import type { SessionState } from "@/state/session";
import { listSessions, MAX_TITLE } from "./history";

/** Aus dem Fenster kommt freier Text; er soll in eine Zeile der Liste passen. */
export function cleanTitle(raw: unknown): string {
  const title = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
  if (!title) throw new Error("Der Name darf nicht leer sein.");
  if (title.length > MAX_TITLE) throw new Error(`Der Name darf höchstens ${MAX_TITLE} Zeichen haben.`);
  return title;
}

/** Nur bekannte Sitzungen: Die Kennung kommt aus dem Browser und wird Teil eines Dateinamens. */
async function known(cwd: string, id: string): Promise<LocalStateRepository> {
  if (!(await listSessions(cwd, Infinity)).some((s) => s.id === id)) throw new Error("Sitzung nicht gefunden.");
  return new LocalStateRepository(createPersistencePaths(cwd));
}

export async function loadStoredSession(cwd: string, id: string): Promise<SessionState> {
  const session = await (await known(cwd, id)).loadSessionState(id);
  if (!session) throw new Error("Sitzung nicht gefunden.");
  return session;
}

/** Das Datum bleibt, sonst rutschte ein alter Chat durch das Umbenennen nach oben. */
export async function renameStoredSession(cwd: string, id: string, title: string): Promise<void> {
  const session = await loadStoredSession(cwd, id);
  await new LocalStateRepository(createPersistencePaths(cwd)).saveSessionState({ ...session, context: { ...session.context, title: cleanTitle(title) } });
}

export async function deleteStoredSession(cwd: string, id: string): Promise<void> {
  await (await known(cwd, id)).deleteSessionState(id);
}
