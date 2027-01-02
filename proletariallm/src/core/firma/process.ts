import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { killTree } from "@/runtime/tools/core/bashTool";
import { inApp } from "@/runtime/tools/core/util";
import type { WorkerEvent } from "./protocol";

export const WORKER_FLAG = "--firma-auftrag";
const MAX_ERRORS = 4000;
const STOP_GRACE_MS = 15_000;

export interface Worker {
  stop(): void;
  /** Der Sammelzweig darf jetzt eingeholt werden */
  go(): void;
  /** Fertig, wenn der Prozess weg ist; Text der Fehlerausgabe für den Fall, dass kein „ende“ kam */
  done: Promise<string>;
}
export type StartWorker = (file: string, onEvent: (event: WorkerEvent) => void) => Worker;

/** Das fertige Programm ruft sich selbst auf, sonst startet Bun die Quelle. */
export function workerCommand(file: string, program = process.execPath): string[] {
  if (/^proletaria/i.test(basename(program))) return [program, WORKER_FLAG, file];
  const root = join(import.meta.dir, "..", "..", "..");
  return [program, `--config=${join(root, "bunfig.toml")}`, "--no-env-file", "run", join(root, "src", "main.ts"), WORKER_FLAG, file];
}

/** env: Umgebung vom Programmstart, also ohne die Werte des gerade offenen Projekts. */
export const startWorkerWith = (env: NodeJS.ProcessEnv): StartWorker => (file, onEvent) => {
  const [command, ...args] = workerCommand(file);
  // Nicht im Projektordner starten: Dort könnten .env und bunfig.toml liegen
  const child = spawn(command, args, { cwd: homedir(), env, stdio: ["pipe", "pipe", "pipe"], windowsHide: inApp() });
  let rest = "";
  let errors = "";
  const read = (line: string) => {
    let event: WorkerEvent;
    try { event = JSON.parse(line) as WorkerEvent; } catch { return; }
    onEvent(event);
  };
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    const lines = (rest + chunk).split("\n");
    rest = lines.pop()!;
    for (const line of lines) read(line);
  });
  child.stderr.on("data", (chunk: string) => { errors = (errors + chunk).slice(-MAX_ERRORS); });
  child.stdin.on("error", () => undefined);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const done = new Promise<string>((resolve) => {
    child.on("error", (error) => { errors += error.message; resolve(errors); });
    child.on("close", () => { clearTimeout(timer); if (rest) read(rest); resolve(errors); });
  });
  return {
    done,
    go() { child.stdin.write("weiter\n"); },
    stop() {
      if (timer) return;
      child.stdin.write("stop\n");
      timer = setTimeout(() => killTree(child), STOP_GRACE_MS);
    }
  };
};
