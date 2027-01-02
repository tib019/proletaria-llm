import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, open } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { readJson, type ModelServer, type ProletariaSettings } from "@/config/settings";

const HOME = join(homedir(), ".proletaria");
const LOCAL = ["localhost", "127.0.0.1"];
/** So lange darf ein großes Modell von der Festplatte laden */
const LOAD_TIMEOUT_MS = 180_000;

/** Rechner und Port, aber nur für diesen Rechner */
function localPort(baseUrl: string): string | undefined {
  try { const url = new URL(baseUrl); return LOCAL.includes(url.hostname) ? url.port || "80" : undefined; }
  catch { return undefined; }
}

export const isLocalOllama = (baseUrl: string): boolean => localPort(baseUrl) === "11434";

/**
 * Der Startbefehl zu dieser Adresse. Er kommt nur aus ~/.proletaria/settings.json und gilt nur für die Adresse,
 * die dort steht: Ein fremdes Projekt kann so kein Programm starten.
 */
export async function modelServerFor(baseUrl: string, home = HOME): Promise<ModelServer | undefined> {
  const own = await readJson<ProletariaSettings>(join(home, "settings.json"));
  const server = own?.modelServer;
  const port = localPort(baseUrl);
  if (!port || port !== localPort(own?.baseUrl ?? "")) return undefined;
  const valid = typeof server?.command === "string" && server.command !== "" && Array.isArray(server.args) && server.args.every((arg) => typeof arg === "string");
  return valid ? server : undefined;
}

type Health = "bereit" | "lädt" | "aus";

/** llama-server antwortet auf /health mit 503, solange das Modell lädt. */
const health = (port: string): Promise<Health> =>
  fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(2000) }).then((r) => (r.ok ? "bereit" : "lädt"), () => "aus");

/** Startet den eigenen Modellserver, falls er nicht läuft, und wartet, bis er geladen hat. Er läuft danach weiter. */
export async function ensureModelServer(baseUrl: string, { home = HOME }: { home?: string } = {}): Promise<"bereit" | "fehler" | "keiner"> {
  const server = await modelServerFor(baseUrl, home);
  if (!server) return "keiner";
  const port = localPort(baseUrl)!;
  let ended = false;
  if (await health(port) === "aus") {
    await mkdir(home, { recursive: true });
    const log = await open(join(home, "modellserver.log"), "w");
    try {
      const child = spawn(server.command, server.args, { stdio: ["ignore", log.fd, log.fd], detached: true, windowsHide: true, env: { ...process.env, ...server.env } });
      child.once("error", () => { ended = true; });
      child.once("exit", () => { ended = true; });
      child.unref();
    } finally { await log.close(); }
  }
  const until = Date.now() + LOAD_TIMEOUT_MS;
  while (Date.now() < until) {
    // Erst merken, dann fragen: Hat ein zweites Programm gewonnen, antwortet dessen Server
    const gone = ended;
    const state = await health(port);
    if (state === "bereit") return "bereit";
    if (gone && state === "aus") return "fehler";
    await Bun.sleep(250);
  }
  return "fehler";
}

const ollamaAnswers = () => fetch("http://127.0.0.1:11434/api/version", { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false);

/** Startet Ollama, falls es nicht läuft. Es läuft danach weiter, wie beim Start von Hand. */
async function ensureOllama(): Promise<boolean> {
  if (await ollamaAnswers()) return true;
  const installed = join(process.env.LOCALAPPDATA ?? "", "Programs", "Ollama", "ollama.exe");
  let failed = false;
  spawn(existsSync(installed) ? installed : "ollama", ["serve"], { stdio: "ignore", detached: true, windowsHide: true }).on("error", () => { failed = true; }).unref();
  for (let i = 0; i < 30 && !failed; i += 1) {
    if (await ollamaAnswers()) return true;
    await Bun.sleep(1000);
  }
  return false;
}

/** Sorgt für den Modellserver hinter dieser Adresse. Liefert eine Meldung, wenn er nicht läuft. */
export async function ensureModel(baseUrl: string): Promise<string | undefined> {
  const own = await ensureModelServer(baseUrl);
  if (own === "bereit") return undefined;
  if (own === "fehler") return `Der Modellserver startet nicht. Warum, steht in ${join(HOME, "modellserver.log")}.`;
  if (isLocalOllama(baseUrl) && !(await ensureOllama())) return "Ollama antwortet nicht. Ist es installiert? Ohne den Modellserver kann der Agent nicht antworten.";
  return undefined;
}
