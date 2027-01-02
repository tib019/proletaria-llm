import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { FirmaDesk } from "@/client/web/firma";
import { firmaSlots, readJson, type ProletariaSettings } from "@/config/settings";
import { ensureTrust } from "@/core/app/trust";
import { Firma } from "@/core/firma/firma";
import { startWorkerWith } from "@/core/firma/process";
import type { FolderSwitch } from "./app";
import type { Claim } from "./instance";
import { askTrust, knownProjects } from "./system";

const KICK_MS = 3000;

/** Öffnet die Firma, wenn kein anderes Programm sie hat. Klappt das nicht, läuft alles Übrige trotzdem. */
export async function openFirma(app: FolderSwitch, { env, address, claim: take, root = join(homedir(), ".proletaria", "firma") }: {
  env: NodeJS.ProcessEnv; address: string; claim(folder: string): Promise<Claim | { url: string }>; root?: string;
}): Promise<void> {
  try {
    const claim = await take(root);
    if ("url" in claim) { app.useFirma({ hinweis: "Die Firma ist schon in einem anderen Fenster offen. Dort geht es weiter." }); return; }
    try {
      await claim.publish(address);
      const slots = firmaSlots(await readJson<ProletariaSettings>(join(dirname(root), "settings.json")));
      const desk = new FirmaDesk((hooks) => new Firma({
        ...hooks, root, slots, projects: () => knownProjects(), trusted: (folder) => ensureTrust(folder, askTrust),
        ask: (system, prompt) => app.ask(system, prompt), free: () => app.idle, start: startWorkerWith(env)
      }));
      await desk.load();
      // Der Chat meldet nicht, wenn er fertig ist; kurz nachsehen genügt
      const timer = setInterval(() => desk.kick(), KICK_MS);
      timer.unref?.();
      const close = desk.close.bind(desk);
      desk.close = async () => { clearInterval(timer); await close(); await claim.release(); };
      app.useFirma({ desk });
    } catch (error) { await claim.release(); throw error; }
  } catch (error) { app.useFirma({ hinweis: `Die Firma lässt sich nicht öffnen: ${error instanceof Error ? error.message : String(error)}` }); }
}
