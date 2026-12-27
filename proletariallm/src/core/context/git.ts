import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

export function findGitRoot(cwd: string): string | undefined {
  let dir = cwd;
  for (;;) {
    if (existsSync(join(dir, ".git"))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

/** Branch des Ordners, ohne git zu starten; bei losgelöstem HEAD der kurze Commit. */
export async function currentBranch(cwd: string): Promise<string | undefined> {
  const root = findGitRoot(cwd);
  if (!root) return undefined;
  try {
    let dir = join(root, ".git");
    // In einem Worktree ist .git eine Datei, die auf den echten Ordner zeigt
    if ((await stat(dir)).isFile()) dir = resolve(root, (await readFile(dir, "utf8")).replace(/^gitdir:\s*/, "").trim());
    const head = (await readFile(join(dir, "HEAD"), "utf8")).trim();
    return /^ref: refs\/heads\/(.+)$/.exec(head)?.[1] ?? (/^[0-9a-f]{7,}$/.test(head) ? head.slice(0, 7) : undefined);
  } catch { return undefined; }
}
