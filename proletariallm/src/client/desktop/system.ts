import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { findBrowser } from "@/runtime/documents/render";
import { runProcess } from "@/runtime/tools/core/util";
import { folderKey } from "./instance";

const HOME = join(homedir(), ".proletaria");
const MEMORY = join(HOME, "app.json");

export async function rememberedFolder(): Promise<string | undefined> {
  try {
    const { folder } = JSON.parse(await readFile(MEMORY, "utf8")) as { folder?: unknown };
    return typeof folder === "string" ? folder : undefined;
  } catch { return undefined; }
}
const MAX_PROJECTS = 30;

/** Ordner, die hier schon einmal offen waren, zuletzt geöffnete zuerst; gelöschte und nicht erreichbare fehlen. */
export async function knownProjects(file = MEMORY): Promise<string[]> {
  try {
    const { folder, projects } = JSON.parse(await readFile(file, "utf8")) as { folder?: unknown; projects?: unknown };
    const all = [folder, ...(Array.isArray(projects) ? projects : [])].filter((path): path is string => typeof path === "string");
    const keys = all.map(folderKey);
    // Bei doppelten gilt die erste Nennung: Sie ist die zuletzt geöffnete
    return all.filter((path, i) => keys.indexOf(keys[i]) === i && existsSync(path));
  } catch { return []; }
}
export async function rememberFolder(folder: string, file = MEMORY): Promise<void> {
  const others = (await knownProjects(file)).filter((path) => folderKey(path) !== folderKey(folder));
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify({ folder, projects: [folder, ...others].slice(0, MAX_PROJECTS) }, null, 2));
}

/** Werte kommen über die Umgebung, nie als Teil des Skripts. */
async function dialog(script: string, env: Record<string, string>): Promise<string> {
  const args = ["-NoProfile", "-STA", "-Command", `$ErrorActionPreference = 'Stop'; [Console]::OutputEncoding = [Text.UTF8Encoding]::new(); Add-Type -AssemblyName System.Windows.Forms; ${script}`];
  // PowerShell 7 zeigt die heutige Ordnerauswahl, die mitgelieferte Version 5 nur einen alten Baum
  for (const shell of ["pwsh", "powershell"]) {
    const result = await runProcess(shell, args, { env: { ...process.env, ...env } });
    if (result.code === 0) return result.stdout.trim();
  }
  throw new Error("Das Auswahlfenster ließ sich nicht öffnen.");
}

export async function pickFolder(current?: string, title = "Projektordner für ProletariaLLM wählen"): Promise<string | undefined> {
  const folder = await dialog(
    "$owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false; Opacity = 0; StartPosition = 'CenterScreen' }; $owner.Show(); $owner.Activate(); " +
    "$d = New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description = $env:PLM_TITLE; try { $d.UseDescriptionForTitle = $true } catch {}; $d.SelectedPath = $env:PLM_FOLDER; " +
    "if ($d.ShowDialog($owner) -eq 'OK') { [Console]::Write($d.SelectedPath) }; $owner.Dispose()",
    { PLM_FOLDER: current ?? homedir(), PLM_TITLE: title }
  );
  return folder ? resolve(folder) : undefined;
}

export async function askTrust(folder: string, reasons: string[]): Promise<boolean> {
  const text = `${folder}\n\nDieser Ordner:\n${reasons.map((r) => `- ${r}`).join("\n")}\n\nÖffne ihn nur, wenn du weißt, woher er stammt. Vertraust du ihm?`;
  return (await dialog("[Console]::Write([System.Windows.Forms.MessageBox]::Show($env:PLM_TEXT, 'ProletariaLLM', 'YesNo', 'Warning', 'Button2'))", { PLM_TEXT: text })) === "Yes";
}

export async function showError(text: string): Promise<void> {
  await dialog("[void][System.Windows.Forms.MessageBox]::Show($env:PLM_TEXT, 'ProletariaLLM', 'OK', 'Error')", { PLM_TEXT: text }).catch(() => undefined);
}

const launch = (command: string, args: string[], hidden: boolean) => new Promise<boolean>((done) => {
  const child = spawn(command, args, { stdio: "ignore", detached: true, windowsHide: hidden });
  child.once("error", () => done(false));
  child.once("spawn", () => { child.unref(); done(true); });
});

/** Eigenes Fenster ohne Adressleiste, sonst der Standardbrowser; das eigene Profil hält es vom normalen Browser getrennt. */
export async function openWindow(url: string): Promise<boolean> {
  if (process.env.BROWSER === "none") return true;
  const browser = findBrowser();
  if (browser && await launch(browser, [`--app=${url}`, `--user-data-dir=${join(HOME, "window")}`, "--no-first-run", "--no-default-browser-check", "--window-size=1360,880"], false)) return true;
  return launch("cmd", ["/c", "start", "", url], true);
}

export function isLocalOllama(baseUrl: string): boolean {
  try { const url = new URL(baseUrl); return ["localhost", "127.0.0.1"].includes(url.hostname) && url.port === "11434"; }
  catch { return false; }
}

const answers = () => fetch("http://127.0.0.1:11434/api/version", { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false);

/** Startet Ollama, falls es nicht läuft. Es läuft danach weiter, wie beim Start von Hand. */
export async function ensureOllama(): Promise<boolean> {
  if (await answers()) return true;
  const installed = join(process.env.LOCALAPPDATA ?? "", "Programs", "Ollama", "ollama.exe");
  let failed = false;
  spawn(existsSync(installed) ? installed : "ollama", ["serve"], { stdio: "ignore", detached: true, windowsHide: true }).on("error", () => { failed = true; }).unref();
  for (let i = 0; i < 30 && !failed; i += 1) {
    if (await answers()) return true;
    await Bun.sleep(1000);
  }
  return false;
}
