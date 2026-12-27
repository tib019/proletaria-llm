import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";

/** Ohne das sucht das Modell seinen eigenen Code im Web oder hält sich für einen Serverdienst. */
export function describeSelf(program = process.execPath, script = process.argv[1] ?? ""): string {
  const app = /^proletaria/i.test(basename(program));
  // Als Programm liegt es in dist/ neben src/, sonst ist src/main.ts selbst gestartet
  const root = dirname(dirname(app ? program : script));
  const source = existsSync(join(root, "src", "core", "app")) ? root : undefined;
  return [
    app ? `Programm ${program}` : "",
    source ? `Quellcode ${source}` : "",
    `Einstellungen ${join(homedir(), ".proletaria")}`
  ].filter(Boolean).join(", ");
}
