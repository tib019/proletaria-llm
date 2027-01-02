import { createHash } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { planNeeds } from "./needs";
import { parsePlan, type Plan } from "./parse";
import { commandsFor, committedTasks, findRepo, planStart } from "./runner";

export interface PlanSummary { file: string; title: string; tasks: number; committed: number }
export interface PlanOverview {
  file: string;
  title: string;
  /** Kennung des Inhalts: gestartet wird nur, was angesehen wurde */
  digest: string;
  checks: string[];
  tasks: Array<{ id: string; title: string; files: string[]; committed: boolean; braucht: string[] }>;
  /** Der Plan nennt Abhängigkeiten, ein Raum kann ihn sich teilen */
  teilbar: boolean;
  /** Grund, warum die Braucht-Zeilen unbrauchbar sind */
  needsError: string | null;
  /** Grund, warum ein Start abgelehnt würde */
  blocker: string | null;
  /** unterbrochene Aufgabe, bei der es weitergeht */
  resume: string | null;
}

/** Kennung des Plans: gestartet wird nur, was angesehen wurde. */
export const planDigest = (markdown: string): string => createHash("sha256").update(markdown).digest("hex");

const MAX_DEPTH = 5;
const MAX_FILES = 2000;
const MAX_DIRS = 5000;
const MAX_BYTES = 1_000_000;
const SKIP = new Set(["node_modules", "dist", "build"]);

interface PlanFile { file: string; path: string; markdown: string; plan: Plan; changed: number }

/** Breitensuche, damit bei großen Ordnern zuerst das Naheliegende gefunden wird. */
async function markdownFiles(cwd: string): Promise<string[]> {
  const files: string[] = [];
  let level = [""];
  let seen = 0;
  for (let depth = 0; depth <= MAX_DEPTH && level.length; depth += 1) {
    const next: string[] = [];
    for (const dir of level) {
      if ((seen += 1) > MAX_DIRS) return files;
      for (const entry of await readdir(join(cwd, dir), { withFileTypes: true }).catch(() => [])) {
        const rel = dir ? `${dir}/${entry.name}` : entry.name;
        if (entry.isDirectory() && !entry.name.startsWith(".") && !SKIP.has(entry.name)) next.push(rel);
        else if (entry.isFile() && /\.md$/i.test(entry.name) && files.push(rel) >= MAX_FILES) return files;
      }
    }
    level = next;
  }
  return files;
}

async function readPlan(cwd: string, file: string): Promise<PlanFile | undefined> {
  const path = join(cwd, file);
  try {
    const info = await stat(path);
    if (info.size > MAX_BYTES) return undefined;
    const markdown = await readFile(path, "utf8");
    const plan = parsePlan(markdown);
    // Überschriften wie „A1 – …“ gibt es auch in gewöhnlichen Texten
    return plan.tasks.some((t) => t.files.length || t.commitMessage) ? { file, path, markdown, plan, changed: info.mtimeMs } : undefined;
  } catch { return undefined; }
}

function titleOf({ file, plan }: PlanFile): string {
  return /^#{1,3}\s+(.+)$/m.exec(plan.rules)?.[1].trim() ?? basename(file);
}

export async function listPlans(cwd: string): Promise<PlanSummary[]> {
  const found = (await Promise.all((await markdownFiles(cwd)).map((file) => readPlan(cwd, file)))).filter((p) => p !== undefined);
  const done = new Map<string, ReturnType<typeof committedTasks>>();
  const repos = new Map<string, ReturnType<typeof findRepo>>();
  return Promise.all(found.sort((a, b) => b.changed - a.changed).map(async (p) => {
    const dir = dirname(p.path);
    if (!repos.has(dir)) repos.set(dir, findRepo(cwd, dir));
    const repo = await repos.get(dir);
    if (repo && !done.has(repo)) done.set(repo, committedTasks(repo));
    const committed = repo ? p.plan.tasks.filter((await done.get(repo))!).length : 0;
    return { file: p.file, title: titleOf(p), tasks: p.plan.tasks.length, committed };
  }));
}

/** Übersicht über einen Plan: was er verlangt, was schon committet ist, was ihn blockiert. */
export async function inspectPlan(cwd: string, file: string): Promise<PlanOverview> {
  const found = (await markdownFiles(cwd)).includes(file) ? await readPlan(cwd, file) : undefined;
  if (!found) throw new Error(`Plan nicht gefunden: ${file}`);
  const { plan, path, markdown } = found;
  const start = await planStart(plan.tasks, cwd, path);
  const open = new Set(start.tasks);
  const { needs, teilbar, error } = planNeeds(plan.tasks);
  return {
    file,
    title: titleOf(found),
    digest: planDigest(markdown),
    checks: [...new Set(plan.tasks.flatMap((t) => commandsFor(plan.checks, t)))],
    tasks: plan.tasks.map((t) => ({ id: t.id, title: t.title, files: t.files, committed: !open.has(t), braucht: needs[t.id] })),
    teilbar,
    needsError: error ?? null,
    blocker: start.blocker ?? null,
    resume: start.resuming ? start.tasks[0].id : null
  };
}
