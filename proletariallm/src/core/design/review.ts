import { normalizeImage } from "@/core/images";
import { runDesignTurn, type DesignTurn } from "./agent";
import { checkDesign, screenshotForModel } from "./check";

const PICTURE = "selbstpruefung.png";
const START = "Selbstprüfung des Programms.";

/** Diesen Auftrag hat das Programm geschrieben, nicht der Nutzer */
export const isReview = (text: string) => text.startsWith(START);

/** Eine einzige Runde: Das Modell sieht sein Ergebnis und bessert nach. Geht das Bild nicht, entfällt sie. */
export async function runDesignReview(turn: Omit<DesignTurn, "text" | "selected" | "attached">, onStart: () => void): Promise<void> {
  const { store, name, images, sessionStore } = turn;
  const { kind, size } = await store.meta(name);
  const html = await store.inline(name, await store.read(name));
  if (!images || !html) return;
  const signal = turn.services?.signal;
  let shown;
  let findings: string[];
  try {
    const [png, found] = await Promise.all([screenshotForModel(html, kind, size, signal), checkDesign(html, kind, size, signal)]);
    shown = await images.save(await normalizeImage(png), PICTURE);
    findings = found.map((one) => `- ${one.text}`);
  } catch { return; }
  if (signal?.aborted) return;
  // Wird es beim Nachbessern schlechter, lässt sich der erste Stand zurückholen
  await store.saveVersion(name);
  onStart();
  const text = [
    `${START} So sieht dein Entwurf aus${{ webseite: ", bei 1280 px Breite und nur der Anfang", app: ", die Ansichten nebeneinander", canvas: "", logo: "" }[kind]}.`,
    findings.length ? `Gemessen:\n${findings.join("\n")}` : "Gemessen wurde kein Fehler.",
    "Bessere höchstens fünf Dinge mit design_edit nach, die wirklich stören: Lesbarkeit, Ausrichtung, Abstände, Rangordnung. Schreibe den Entwurf nicht neu. Ist alles gut, ändere nichts. Antworte in einem Satz."
  ].join("\n");
  try { await runDesignTurn({ ...turn, text, attached: [shown] }); }
  finally {
    // Das Bild zeigt ab jetzt einen alten Stand; es soll nicht in jede weitere Anfrage
    sessionStore.updateState((state) => ({ ...state, messages: state.messages.map((message) => (message.parts.some((part) => part.type === "image" && part.name === PICTURE) ? { ...message, parts: message.parts.filter((part) => part.type !== "image" || part.name !== PICTURE) } : message)) }));
  }
}
