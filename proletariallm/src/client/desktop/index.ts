import { startOnFreePort } from "@/client/web";
import { startUiServer } from "@/client/web/server";
import { closeRuntime, openRuntime } from "@/core/app/lifecycle";
import type { AppRuntime } from "@/core/app/runtime";
import { chooseStart, FolderSwitch, keepClaims, openFirst, untilClosed } from "./app";
import { openFirma } from "./firma";
import { AlreadyOpen, type Claim } from "./instance";
import { askTrust, ensureOllama, isLocalOllama, knownProjects, openWindow, pickFolder, rememberedFolder, rememberFolder, showError } from "./system";
import { ensureTrust, UntrustedFolder } from "@/core/app/trust";

/** Startet Modellserver, Agent und Fenster zusammen und beendet sich mit dem letzten Fenster. */
export async function runDesktop(args: string[]): Promise<void> {
  // Bevor ein Projekt seine Umgebungswerte setzt: So beginnt später jeder Auftrag der Firma
  const env = { ...process.env };
  const claims = new Map<AppRuntime, Claim>();
  const claimFolder = keepClaims();
  let address: string | undefined;
  const open = async (cwd: string) => {
    // Schon vor dem Anspruch fragen: Solange die Frage offen steht, hielte ein zweiter Start den Ordner sonst für belegt
    if (!(await ensureTrust(cwd, askTrust))) throw new UntrustedFolder();
    const claim = await claimFolder(cwd);
    if ("url" in claim) throw new AlreadyOpen(claim.url);
    try {
      const runtime = await openRuntime(cwd, askTrust);
      // Manches löst Pfade gegen den Arbeitsordner des Programms auf
      process.chdir(cwd);
      if (address) await claim.publish(address);
      claims.set(runtime, claim);
      return runtime;
    } catch (error) { await claim.release(); throw error; }
  };
  const close = async (runtime: AppRuntime) => {
    try { await closeRuntime(runtime); }
    finally { await claims.get(runtime)?.release(); claims.delete(runtime); }
  };

  let runtime: AppRuntime | undefined;
  try { runtime = await openFirst(await chooseStart(args[0], await rememberedFolder(), () => pickFolder()), { open, pick: pickFolder, report: showError }); }
  catch (error) {
    if (!(error instanceof AlreadyOpen)) throw error;
    // Der Ordner läuft schon: nur ein weiteres Fenster dazu
    await openWindow(error.url);
    return;
  }
  if (!runtime) return;
  await rememberFolder(runtime.runtimeContext.cwd);
  const app = new FolderSwitch(runtime, { open, close, pick: pickFolder, changed: (folder) => rememberFolder(folder), projects: () => knownProjects(), hold: claimFolder });
  const windows = untilClosed();
  const ui = startOnFreePort((port) => startUiServer(app, { port, onWindows: windows.count }));
  address = ui.url;
  await claims.get(runtime)?.publish(address);
  await openFirma(app, { env, address, claim: claimFolder });

  const opened = await openWindow(address);
  const { providerId, providerSettings } = runtime.appStore.getState().config;
  if (opened && providerId === "openai-compatible" && isLocalOllama(providerSettings.openaiCompatible.baseUrl)) {
    void ensureOllama().then((ok) => { if (!ok) app.notify("Ollama antwortet nicht. Ist es installiert? Ohne den Modellserver kann der Agent nicht antworten."); });
  }
  const seen = opened && (await windows.done);
  await app.close();
  ui.stop();
  if (!seen) await showError("Es ließ sich kein Fenster öffnen. ProletariaLLM braucht Chrome, Edge oder einen anderen Browser.");
}
