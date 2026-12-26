/** Baut dist/ProletariaLLM.exe: Agent, Server und Oberfläche in einer Datei. Aufruf: bun run build:exe */
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
await mkdir(join(root, "dist"), { recursive: true });
const result = await Bun.build({
  entrypoints: [join(root, "src", "desktop.ts")],
  minify: true,
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  compile: {
    target: "bun-windows-x64",
    outfile: join(root, "dist", "ProletariaLLM.exe"),
    // Der Projektordner darf dem Programm weder Umgebung noch Startcode unterschieben
    autoloadDotenv: false,
    autoloadBunfig: false,
    windows: { icon: join(root, "scripts", "app.ico"), hideConsole: true, title: "ProletariaLLM", description: "ProletariaLLM", version: "0.1.0.0" }
  }
} as Bun.BuildConfig);
if (!result.success) { for (const entry of result.logs) console.error(entry); process.exit(1); }
console.log(`Gebaut: ${result.outputs[0].path}`);
