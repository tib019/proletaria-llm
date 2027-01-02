import { lstat, mkdir, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { folderKey } from "@/client/desktop/instance";
import { PLAN_MARKER } from "@/core/plan/runner";
import { runProcess } from "@/runtime/tools/core/util";

export interface Workspace { repo: string; path: string; branch: string; target: string }
/** `uebrig`: gemergt, aber der Ordner ließ sich nicht löschen, z. B. weil dort noch ein Prozess läuft. */
export type MergeResult = { ok: true; uebrig?: string } | { ok: false; reason: "offene_aenderungen" | "anderer_branch" | "datei_im_weg" | "konflikt" };

export async function git(cwd: string, ...args: string[]): Promise<string> {
  const r = await runProcess("git", ["-C", cwd, ...args], { timeoutMs: 120_000 });
  if (r.code !== 0) throw new Error(`git ${args[0]}: ${r.stderr.trim() || r.stdout.trim()}`);
  return r.stdout.trim();
}
const SAFE = /^[a-z0-9-]{1,60}$/;

const chains = new Map<string, Promise<unknown>>();
/** Was am selben Repo arbeitet, läuft nacheinander: Zwei Merges zugleich zerstören den Index. */
export function inRepo<T>(repo: string, action: () => Promise<T>): Promise<T> {
  const key = folderKey(repo);
  const done = (chains.get(key) ?? Promise.resolve()).then(action);
  chains.set(key, done.catch(() => undefined));
  return done;
}

/** Git-Aufrufe im Hauptprozess ohne Hooks: Ein relativer Hook-Pfad zeigte auf Dateien, die der Agent ändert. */
const NO_HOOKS = ["-c", "core.hooksPath=/dev/null"];

/** Ein Aufruf des Hauptprozesses in einem Ordner, den ein Agent beschrieben hat. */
const inAgent = (dir: string, ...args: string[]) => git(dir, ...NO_HOOKS, ...args);

/** from: Der Branch beginnt dort und gehört dorthin (Sammelzweig) statt zum Branch des Projekts. */
export interface NewWorkspace { repo: string; root: string; agent: string; job: string; from?: string }
export const createWorkspace = (options: NewWorkspace): Promise<Workspace> => inRepo(options.repo, () => create(options));

async function create(options: NewWorkspace): Promise<Workspace> {
  const { repo, root, agent, job, from } = options;
  if (!SAFE.test(agent) || !SAFE.test(job)) throw new Error("Ungültige Kennung für den Workspace.");
  const target = from ?? await git(repo, "symbolic-ref", "--short", "HEAD").catch(() => { throw new Error("Im Projekt ist kein Branch ausgecheckt."); });
  const path = join(root, "workspaces", agent, job);
  const branch = `firma/${agent}/${job}`;
  await mkdir(dirname(path), { recursive: true });
  await git(repo, ...(from ? NO_HOOKS : []), "worktree", "add", "-b", branch, path, from ?? "HEAD");
  return { repo, path, branch, target };
}

const branchOf = (dir: string) => git(dir, "symbolic-ref", "--short", "HEAD").catch(() => "");

/** Git überschreibt ignorierte Dateien beim Merge ohne Rückfrage, z. B. eine .env. */
async function untrackedInTheWay(ws: Workspace): Promise<boolean> {
  const list = async (...args: string[]) => (await git(ws.repo, ...args)).split("\0").filter(Boolean);
  const ignoreCase = (await git(ws.repo, "config", "--get", "core.ignorecase").catch(() => "")) === "true";
  const fold = (path: string) => (ignoreCase ? path.toLowerCase() : path);
  const parents = (path: string) => path.split("/").slice(0, -1).map((_, i, all) => all.slice(0, i + 1).join("/"));
  // Ganz unversionierte Ordner nennt git nur einmal, mit / am Ende: node_modules/
  const own = (await list("ls-files", "-z", "--others", "--directory", "--no-empty-directory")).map(fold);
  const files = new Set(own.filter((p) => !p.endsWith("/")));
  const folders = new Set(own.filter((p) => p.endsWith("/")).map((p) => p.slice(0, -1)));
  const above = new Set(own.flatMap((p) => parents(p.replace(/\/$/, ""))));
  for (const path of await list("diff", "-z", "--no-renames", "--name-only", "--diff-filter=d", `HEAD...${ws.branch}`)) {
    const key = fold(path);
    if (files.has(key) || folders.has(key) || above.has(key) || parents(key).some((p) => files.has(p))) return true;
    if (!parents(key).some((p) => folders.has(p))) continue;
    // In einem unversionierten Ordner entscheidet, was dort wirklich liegt
    for (const step of [...parents(path), path]) {
      const found = await lstat(join(ws.repo, step)).catch(() => undefined);
      if (!found) break;
      if (step === path || !found.isDirectory()) return true;
    }
  }
  return false;
}

const merging = async (repo: string) => (await git(repo, "rev-parse", "-q", "--verify", "MERGE_HEAD").catch(() => "")) !== "";

export const acceptWorkspace = (ws: Workspace): Promise<MergeResult> => inRepo(ws.repo, () => accept(ws));

async function accept(ws: Workspace): Promise<MergeResult> {
  // Sonst würde der falsche Stand gemergt und die eigentliche Arbeit danach gelöscht
  if ((await branchOf(ws.path)) !== ws.branch) return { ok: false, reason: "anderer_branch" };
  if (await inAgent(ws.path, "status", "--porcelain", "--untracked-files=normal")) return { ok: false, reason: "offene_aenderungen" };
  if (await git(ws.repo, "status", "--porcelain", "--untracked-files=no")) return { ok: false, reason: "offene_aenderungen" };
  // Ein offener Merge des Nutzers kann bei leerem Status bestehen; er gehört nicht uns
  if (await merging(ws.repo)) return { ok: false, reason: "offene_aenderungen" };
  if ((await branchOf(ws.repo)) !== ws.target) return { ok: false, reason: "anderer_branch" };
  if (await untrackedInTheWay(ws)) return { ok: false, reason: "datei_im_weg" };
  try { await git(ws.repo, "merge", "--no-ff", "--no-edit", ws.branch); }
  catch (error) {
    const conflict = await git(ws.repo, "ls-files", "--unmerged");
    // Auch ein Hook kann den Merge auf halbem Weg stoppen
    if (await merging(ws.repo)) await git(ws.repo, "merge", "--abort");
    if (!conflict) throw error;
    return { ok: false, reason: "konflikt" };
  }
  // Gemergt ist gemergt: Ein gesperrter Ordner macht die Abnahme nicht ungültig
  try { await discard(ws); } catch { return { ok: true, uebrig: ws.path }; }
  return { ok: true };
}

/** Ein noch nicht geprüfter Merge: Steht die Datei noch da, wurde beim Einholen mittendrin beendet. */
export const MERGE_MARKER = "proletaria-einholen.json";
export const gitFile = async (dir: string, name: string) => resolve(dir, await git(dir, "rev-parse", "--git-path", name));

/** Setzt Branch und Ordner hart auf ref, für die nächste Aufgabe. Ignoriertes wie node_modules bleibt liegen. */
export const startFrom = (ws: Workspace, ref: string): Promise<void> => inRepo(ws.repo, async () => {
  // Beendet auch angefangene Merges
  await inAgent(ws.path, "reset", "--hard");
  await inAgent(ws.path, "checkout", "-f", "-B", ws.branch, ref);
  await inAgent(ws.path, "clean", "-fd");
  // Merkzettel gelten der alten Aufgabe: Nichts davon darf in der neuen weiterlaufen
  for (const name of [PLAN_MARKER, MERGE_MARKER]) await rm(await gitFile(ws.path, name), { force: true });
});

/** Rückt den Sammelzweig auf den Stand des Branchs vor, nur per Fast-Forward. false: nichts geändert. */
export const advance = (collector: Workspace, branch: string): Promise<boolean> => inRepo(collector.repo, async () => {
  if ((await branchOf(collector.path)) !== collector.branch) return false;
  return git(collector.path, ...NO_HOOKS, "merge", "--ff-only", branch).then(() => true, () => false);
});

/** Verwirft, was nicht committet ist. Ignoriertes wie node_modules bleibt liegen. */
export async function resetWorkspace(ws: Pick<Workspace, "path">): Promise<void> {
  await inAgent(ws.path, "reset", "--hard");
  await inAgent(ws.path, "clean", "-fd");
}

/** Committet, was noch offen ist, damit beim Zurückgeben nichts verloren geht.
 * Ohne Hooks: Sie liefen im Hauptprozess, und ein relativer Hook-Pfad zeigte auf Dateien des Agenten. */
export async function saveWorkspace(ws: Workspace, message: string): Promise<void> {
  await inAgent(ws.path, "add", "-A");
  if (await inAgent(ws.path, "diff", "--cached", "--name-only")) await inAgent(ws.path, "commit", "--no-verify", "-m", message);
}

/** Alles, was der Workspace gegenüber dem Projekt ändert. */
export const workspaceDiff = (ws: Workspace): Promise<string> => git(ws.repo, "diff", `${ws.target}...${ws.branch}`);

/** Sichert dasselbe als Datei, die sich anwenden lässt: mit Binärdateien und ohne den Umweg über Text. */
export async function saveDiff(ws: Workspace, file: string): Promise<void> {
  await git(ws.repo, "diff", "--binary", `--output=${file}`, `${ws.target}...${ws.branch}`);
}

/** Lässt sich wiederholen, falls beim ersten Mal noch etwas gesperrt war. */
export const discardWorkspace = (ws: Workspace): Promise<void> => inRepo(ws.repo, () => discard(ws));

async function discard(ws: Workspace): Promise<void> {
  // Zweimal --force: auch gesperrte Worktrees. Scheitert git, räumt rm den Rest weg oder meldet, was klemmt
  await git(ws.repo, "worktree", "remove", "--force", "--force", ws.path).catch(() => undefined);
  await rm(ws.path, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
  await git(ws.repo, "worktree", "prune");
  if (await git(ws.repo, "branch", "--list", ws.branch)) await git(ws.repo, "branch", "-D", ws.branch);
}

/** Sichert als Datei, was nicht committet ist, und leert den Workspace. Committetes bleibt. */
export async function setAside(ws: Pick<Workspace, "path">, file: string): Promise<void> {
  await inAgent(ws.path, "add", "-A");
  // Beim zweiten Versuch ist nichts mehr offen: die gesicherte Datei nicht mit einer leeren überschreiben
  if (!(await inAgent(ws.path, "diff", "--cached", "--name-only"))) return;
  await inAgent(ws.path, "diff", "--cached", "--binary", `--output=${file}`);
  await resetWorkspace(ws);
}
