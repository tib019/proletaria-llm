import { startOnFreePort } from "@/client/web";
import { startUiServer } from "@/client/web/server";
import { closeRuntime, openRuntime } from "@/core/app/lifecycle";
import { chooseStart, FolderSwitch, untilClosed } from "./app";
import { ensureOllama, isLocalOllama, openWindow, pickFolder, rememberedFolder, rememberFolder } from "./system";

/** Startet Modellserver, Agent und Fenster zusammen und beendet sich mit dem letzten Fenster. */
export async function runDesktop(args: string[]): Promise<void> {
  const folder = await chooseStart(args[0], await rememberedFolder(), () => pickFolder());
  if (!folder) return;
  const open = async (cwd: string) => {
    const runtime = await openRuntime(cwd);
    // Manches löst Pfade gegen den Arbeitsordner des Programms auf
    process.chdir(cwd);
    return runtime;
  };
  const runtime = await open(folder);
  await rememberFolder(folder);
  const app = new FolderSwitch(runtime, { open, close: closeRuntime, pick: pickFolder, changed: rememberFolder });
  const windows = untilClosed();
  const ui = startOnFreePort((port) => startUiServer(app, { port, onWindows: windows.count }));
  openWindow(ui.url);

  const { providerId, providerSettings } = runtime.appStore.getState().config;
  if (providerId === "openai-compatible" && isLocalOllama(providerSettings.openaiCompatible.baseUrl)) {
    void ensureOllama().then((ok) => { if (!ok) app.notify("Ollama antwortet nicht. Ist es installiert? Ohne den Modellserver kann der Agent nicht antworten."); });
  }
  await windows.done;
  await app.close();
  ui.stop();
}
