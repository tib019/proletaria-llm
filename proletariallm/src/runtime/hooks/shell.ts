import { existsSync } from "node:fs";
import { delimiter, join } from "node:path";

const isWindows = process.platform === "win32";
let found: string | null | undefined;

/** Bewusst über die Git-Installation gesucht: „bash“ aus dem PATH startet unter Windows meist WSL. */
export function findGitBash(): string | undefined {
  if (found === undefined) {
    const { PATH, Path, ProgramFiles, LOCALAPPDATA } = process.env;
    const gitDirs = (PATH ?? Path ?? "").split(delimiter).filter((dir) => dir && existsSync(join(dir, "git.exe")));
    const roots = [
      ...gitDirs.flatMap((dir) => [join(dir, ".."), join(dir, "..", "..")]),
      ...(ProgramFiles ? [join(ProgramFiles, "Git")] : []),
      ...(LOCALAPPDATA ? [join(LOCALAPPDATA, "Programs", "Git")] : [])
    ];
    found = roots.map((root) => join(root, "bin", "bash.exe")).find((file) => existsSync(file)) ?? null;
  }
  return found ?? undefined;
}

/** Hooks im Claude-Code-Format sind bash. PowerShell ist nur der Ersatz, wenn unter Windows kein Git da ist. */
export function hookShell(command: string, bash = isWindows ? undefined : "bash"): { file: string; args: string[] } {
  if (bash) return { file: bash, args: ["-c", command] };
  // -Command macht aus jedem Fehlercode eines Programms eine 1; Code 2 heißt aber „blockieren“
  const wrapped = `${command}\n$ok = $?; if ($LASTEXITCODE -ne $null) { exit $LASTEXITCODE }; if (-not $ok) { exit 1 }`;
  return { file: "powershell", args: ["-NoProfile", "-Command", wrapped] };
}
