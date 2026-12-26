import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

export interface Claim {
  /** Adresse nachtragen, sobald der Server läuft */
  publish(url: string): Promise<void>;
  release(): Promise<void>;
}
interface Holder { pid: number; url?: string }

export const folderKey = (folder: string): string => (process.platform === "win32" ? resolve(folder).toLowerCase() : resolve(folder));

export class AlreadyOpen extends Error {
  constructor(readonly url: string) { super("Dieser Ordner ist schon in einem anderen Fenster offen."); }
}

function parse(text: string): Holder | undefined {
  try { const value = JSON.parse(text) as Holder; return typeof value.pid === "number" ? value : undefined; } catch { return undefined; }
}

async function probe({ pid, url }: Holder): Promise<"open" | "starting" | "gone"> {
  try { process.kill(pid, 0); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "EPERM") return "gone"; }
  if (!url) return "starting";
  // Windows vergibt Prozessnummern neu; erst die Antwort mit dem richtigen Schlüssel beweist, dass es das Programm ist
  try { return (await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(2000) })).status === 303 ? "open" : "gone"; }
  catch (error) { return error instanceof Error && error.name === "TimeoutError" ? "starting" : "gone"; }
}

/** Je Ordner ein Programm: Zwei würden sich die Sitzung überschreiben und gleichzeitig im selben Repo arbeiten. */
export async function claimFolder(folder: string, { dir = join(homedir(), ".proletaria", "instances"), wait = 30_000 } = {}): Promise<Claim | { url: string }> {
  await mkdir(dir, { recursive: true });
  const file = join(dir, `${createHash("sha256").update(folderKey(folder)).digest("hex").slice(0, 16)}.json`);
  const write = (flag: string, url?: string) => writeFile(file, JSON.stringify({ pid: process.pid, url }), { flag });
  const since = Date.now();
  for (;;) {
    try { await write("wx"); break; }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
    const text = await readFile(file, "utf8").catch(() => "");
    const holder = parse(text);
    const state = holder ? await probe(holder) : "starting";
    if (state === "open") return { url: holder!.url! };
    if (state === "gone" || Date.now() - since > (holder ? wait : Math.min(wait, 2000))) {
      if ((await readFile(file, "utf8").catch(() => "")) === text) await rm(file, { force: true });
    } else await Bun.sleep(100);
  }
  return {
    publish: (url) => write("w", url),
    async release() { if (parse(await readFile(file, "utf8").catch(() => ""))?.pid === process.pid) await rm(file, { force: true }); }
  };
}
