import { readFile, rm, writeFile } from "node:fs/promises";
import { git, gitFile, inRepo, MERGE_MARKER, resetWorkspace } from "./workspace";

const MAX_OUTPUT = 2500;
/** Ändert sich eine davon, muss neu eingerichtet werden. */
export const LOCKSPECS = ["bun.lock", "package-lock.json", "pnpm-lock.yaml", "yarn.lock", "uv.lock", "Cargo.lock"].map((name) => `:(glob)**/${name}`);

export interface Integrate {
  /** Ordner der Person; die Aufgabe ist dort committet */
  workspace: string;
  sammelzweig: string;
  checks: string[];
  run(command: string, cwd: string): Promise<{ ok: boolean; output: string }>;
  /** Einrichten im Ordner, wenn der Merge eine Lockdatei geändert hat */
  setUp?(): Promise<{ ok: boolean; output: string }>;
}
export type Integrated = { ok: true } | { ok: false; grund: "konflikt" | "rot"; text: string };

const rev = (dir: string, ref: string) => git(dir, "rev-parse", "-q", "--verify", ref).catch(() => "");

/** Holt den Sammelzweig in den eigenen Branch und prüft erneut. Bei Konflikt oder Rot steht der Ordner wieder wie davor. */
export async function integrate({ workspace, sammelzweig, checks, run, setUp }: Integrate): Promise<Integrated> {
  const marker = await gitFile(workspace, MERGE_MARKER);
  const conflict = await inRepo(workspace, async () => {
    await undoUnchecked(workspace, marker);
    const theirs = await git(workspace, "rev-parse", "--verify", `${sammelzweig}^{commit}`);
    // Schon enthalten: Es gibt nichts Neues zu prüfen
    if (await git(workspace, "merge-base", "--is-ancestor", theirs, "HEAD").then(() => true, () => false)) return "enthalten" as const;
    await writeFile(marker, JSON.stringify({ head: await rev(workspace, "HEAD"), merge: theirs }));
    try { await git(workspace, "merge", "--no-ff", "--no-edit", "--no-verify", sammelzweig); }
    catch (error) {
      const files = await git(workspace, "-c", "core.quotepath=off", "diff", "--name-only", "--diff-filter=U");
      if (await rev(workspace, "MERGE_HEAD")) await git(workspace, "merge", "--abort");
      await rm(marker, { force: true });
      if (!files) throw error;
      return files;
    }
    return "";
  });
  if (conflict === "enthalten") return { ok: true };
  if (conflict) return { ok: false, grund: "konflikt", text: `Konflikt beim Zusammenführen mit dem Sammelzweig in:\n${conflict}` };
  let green = false;
  try {
    if (setUp && await git(workspace, "diff", "--name-only", "HEAD^1", "HEAD", "--", ...LOCKSPECS)) {
      const result = await setUp();
      // Was dabei an versionierten Dateien entsteht, gehört nicht zur Arbeit; der Merge bleibt
      await resetWorkspace({ path: workspace });
      if (!result.ok) return { ok: false, grund: "rot", text: `Das Einrichten nach dem Zusammenführen ist fehlgeschlagen:\n${result.output.slice(-MAX_OUTPUT)}` };
    }
    for (const command of checks) {
      const result = await run(command, workspace);
      if (!result.ok) return { ok: false, grund: "rot", text: `Nach dem Zusammenführen fehlgeschlagen: ${command}\n${result.output.slice(-MAX_OUTPUT)}` };
    }
    green = true;
    return { ok: true };
  } finally {
    await inRepo(workspace, async () => {
      if (!green) await undoUnchecked(workspace, marker);
      await rm(marker, { force: true });
    });
  }
}

/** Nimmt einen Merge zurück, dessen Prüfungen nie grün waren. Nur, wenn der Ordner noch genau dort steht. */
async function undoUnchecked(workspace: string, marker: string): Promise<void> {
  const saved = await readFile(marker, "utf8").then((text) => JSON.parse(text) as { head?: string; merge?: string }).catch(() => undefined);
  if (saved?.head && saved.merge) {
    const head = await rev(workspace, "HEAD");
    const halfway = head === saved.head && (await rev(workspace, "MERGE_HEAD")) === saved.merge;
    const committed = (await rev(workspace, "HEAD^1")) === saved.head && (await rev(workspace, "HEAD^2")) === saved.merge;
    if (halfway || committed) await git(workspace, "reset", "--hard", saved.head);
  }
  await rm(marker, { force: true });
}
