import { asSessionId } from "@/shared/types";
import { createAppState, normalizeAppState, type AppState } from "@/state/app";
import { compactSessionState, createSessionState, type SessionState } from "@/state/session";
import { createPersistencePaths, LocalStateRepository } from "@/persistence/storage";

export interface ResumeResult {
  appState: AppState;
  sessionState: SessionState;
  repository: LocalStateRepository;
  resumed: boolean;
}

export async function loadOrCreateRuntimeState(cwd: string, fresh = false): Promise<ResumeResult> {
  const repository = new LocalStateRepository(createPersistencePaths(cwd));
  const storedAppState = await repository.loadAppState();

  if (storedAppState?.currentSessionId && !fresh) {
    const storedSessionState = await repository.loadSessionState(storedAppState.currentSessionId);

    if (storedSessionState) {
      const normalizedAppState = normalizeAppState(storedAppState);
      const compactedSessionState = compactSessionState(storedSessionState);

      if (JSON.stringify(normalizedAppState) !== JSON.stringify(storedAppState)) {
        await repository.saveAppState(normalizedAppState);
      }

      if (JSON.stringify(compactedSessionState) !== JSON.stringify(storedSessionState)) {
        await repository.saveSessionState(compactedSessionState);
      }

      return {
        appState: normalizedAppState,
        sessionState: compactedSessionState,
        repository,
        resumed: true
      };
    }
  }

  const appState = storedAppState ? normalizeAppState(storedAppState) : createAppState();
  const sessionState = createSessionState(asSessionId(crypto.randomUUID()), cwd);
  appState.currentSessionId = sessionState.id;

  await repository.saveAppState(appState);
  await repository.saveSessionState(sessionState);

  return {
    appState,
    sessionState,
    repository,
    resumed: false
  };
}
