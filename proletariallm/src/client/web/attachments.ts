import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { runProcess } from "@/runtime/tools/core/util";
import type { IssueList } from "./state";

export const MAX_FILE_BYTES = 25 * 1024 * 1024;
const FOLDER = ".proletaria/anhaenge";

/** Der Name kommt aus dem Fenster und wird Teil eines Pfads: nur Buchstaben, Ziffern und harmlose Zeichen. */
export function safeName(raw: string): string {
  const name = (raw.split(/[\\/]/).at(-1) ?? "").replace(/[^\p{L}\p{N}._ -]/gu, "_").replace(/^[. ]+|[. ]+$/g, "");
  if (name.length <= 80) return name || "datei";
  const end = /\.[\p{L}\p{N}]{1,8}$/u.exec(name)?.[0] ?? "";
  return name.slice(0, 80 - end.length) + end;
}

/** Legt eine angehängte Datei im Projekt ab und nennt den ganzen Pfad: Einen relativen mit .proletaria sucht das Modell im Benutzerordner. */
export async function saveAttachment(cwd: string, name: string, bytes: Uint8Array): Promise<string> {
  if (bytes.length > MAX_FILE_BYTES) throw new Error("Die Datei ist zu groß, höchstens 25 MB.");
  await mkdir(join(cwd, FOLDER), { recursive: true });
  const path = join(cwd, FOLDER, `${crypto.randomUUID().slice(0, 8)}-${safeName(name)}`);
  await writeFile(path, bytes, { flag: "wx" });
  return path;
}

/** Hat der Ordner ein Repo auf GitHub? Fragt nur die Git-Einstellungen, nicht das Netz. */
export async function onGithub(cwd: string): Promise<boolean> {
  const result = await runProcess("git", ["remote", "-v"], { cwd, timeoutMs: 5000 });
  return result.code === 0 && /github\.com[:/]/.test(result.stdout);
}

/** Offene Issues des Repos in diesem Ordner, mit dem gh-Konto des Nutzers. */
export async function openIssues(cwd: string): Promise<IssueList> {
  const env = { ...process.env, GH_PAGER: "", GH_PROMPT_DISABLED: "1", NO_COLOR: "1" };
  const run = async (args: string[]) => {
    const result = await runProcess("gh", args, { cwd, timeoutMs: 30_000, env });
    if (result.timedOut) throw new Error("GitHub antwortet nicht.");
    if (result.code === 127) throw new Error("gh ist nicht installiert (cli.github.com).");
    if (result.code !== 0) throw new Error(`GitHub: ${result.stderr.trim().slice(0, 300) || `Fehler ${result.code}`}`);
    return result.stdout;
  };
  const [repo, issues] = await Promise.all([run(["repo", "view", "--json", "nameWithOwner"]), run(["issue", "list", "--state", "open", "--limit", "50", "--json", "number,title"])]);
  return { repo: (JSON.parse(repo) as { nameWithOwner: string }).nameWithOwner, issues: JSON.parse(issues) as IssueList["issues"] };
}
