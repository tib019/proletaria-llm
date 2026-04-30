import { join, resolve } from "node:path";

export interface PersistencePaths {
  rootDir: string;
  appStateFile: string;
  sessionsDir: string;
}

export function createPersistencePaths(cwd: string): PersistencePaths {
  const rootDir = resolve(cwd, ".proletaria");

  return {
    rootDir,
    appStateFile: join(rootDir, "app-state.json"),
    sessionsDir: join(rootDir, "sessions")
  };
}
