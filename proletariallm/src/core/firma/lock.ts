import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { folderKey } from "@/client/desktop/instance";

const WAIT_MS = 300;
/** So lange darf zwischen Anlegen und Schreiben vergehen, bevor eine leere Datei als verwaist gilt */
const EMPTY_GRACE_MS = 2000;
/** Ein Prüfbefehl endet nach 10 Minuten. Ältere Sperren sind verwaist, auch wenn ein fremder Prozess inzwischen die Nummer trägt */
const MAX_HOLD_MS = 660_000;
const FREE = "frei";
const ABORTED = "Vom Nutzer angehalten.";
/** Unter Windows scheitern Anlegen, Lesen und Löschen kurz auch so */
const BUSY = new Set(["EEXIST", "EPERM", "EBUSY"]);
const isBusy = (error: unknown) => BUSY.has((error as NodeJS.ErrnoException).code ?? "");

export const lockFile = (root: string, projekt: string): string => join(root, "sperren", createHash("sha256").update(folderKey(projekt)).digest("hex").slice(0, 16));

/** Führt die Aktion aus, während kein anderer Prozess dieselbe Sperre hält. */
export async function withLock<T>(file: string, action: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  await mkdir(dirname(file), { recursive: true });
  let mine: string | undefined;
  while (!mine) {
    if (signal?.aborted) throw new Error(ABORTED);
    mine = await tryLock(file).catch((error) => { if (isBusy(error)) return undefined; throw error; });
    if (!mine) await pause(signal);
  }
  try {
    if (signal?.aborted) throw new Error(ABORTED);
    return await action();
  } finally { await release(mine); }
}

/*
 * Die Sperre ist eine Reihe nummerierter Dateien <file>.<n>, es gilt nur die höchste. Übernommen wird, indem man
 * die nächste Nummer anlegt: Das gelingt nur einem. Die höchste wird nie gelöscht, sonst gäbe es Nummern zweimal.
 */
async function tryLock(file: string): Promise<string | undefined> {
  const top = Math.max(0, ...(await numbers(file)));
  if (top && (await held(`${file}.${top}`))) return undefined;
  const mine = `${file}.${top + 1}`;
  await writeFile(mine, String(process.pid), { flag: "wx" });
  // Wer jetzt eine höhere Nummer sieht, hat nach einem veralteten Stand angelegt
  const all = await numbers(file);
  const late = Math.max(...all) > top + 1;
  for (const n of late ? [top + 1] : all.filter((n) => n <= top)) await rm(`${file}.${n}`, { force: true }).catch(() => undefined);
  return late ? undefined : mine;
}

async function numbers(file: string): Promise<number[]> {
  const prefix = `${basename(file)}.`;
  return (await readdir(dirname(file))).filter((name) => name.startsWith(prefix)).map((name) => Number(name.slice(prefix.length))).filter(Number.isInteger);
}

async function held(path: string): Promise<boolean> {
  // Nicht lesbar heißt: gerade gelöscht oder gesperrt, also gleich noch einmal nachsehen
  const text = await readFile(path, "utf8").catch(() => undefined);
  if (text === undefined) return true;
  if (text === FREE) return false;
  const age = Date.now() - (await stat(path).then((s) => s.mtimeMs, () => Date.now()));
  const pid = Number(text);
  if (Number.isInteger(pid) && pid > 0) return age < MAX_HOLD_MS && alive(pid);
  return age < EMPTY_GRACE_MS;
}

function alive(pid: number): boolean {
  try { process.kill(pid, 0); return true; }
  catch (error) { return (error as NodeJS.ErrnoException).code !== "ESRCH"; }
}

/** Gibt nur die eigene Datei frei. Klappt das gar nicht, endet die Sperre mit dem Prozess. */
async function release(mine: string): Promise<void> {
  for (let tries = 0; tries < 20; tries += 1) {
    try { return await writeFile(mine, FREE); }
    catch (error) { if (!isBusy(error)) return; await Bun.sleep(50); }
  }
}

function pause(signal?: AbortSignal): Promise<void> {
  return new Promise((done) => {
    const end = () => { clearTimeout(timer); signal?.removeEventListener("abort", end); done(); };
    const timer = setTimeout(end, WAIT_MS);
    signal?.addEventListener("abort", end, { once: true });
    if (signal?.aborted) end();
  });
}
