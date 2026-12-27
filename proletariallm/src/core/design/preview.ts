import { CANVAS_SCRIPT, CANVAS_STYLE } from "./canvas";
import { stripIds } from "./ids";

export type PreviewMode = "bearbeiten" | "ansehen";

/** Kein Netz, keine Formulare, keine Rahmen. script: was laufen darf */
export function designPolicy(script: string): string {
  return `default-src 'none'; style-src 'unsafe-inline'; script-src ${script}; img-src data:; font-src data:; form-action 'none'; base-uri 'none'; webrtc 'block'`;
}

/** Was sich an der Regel vorbei auswirken könnte: Weiterleitung, mitgebrachte Freigaben und Verbindungen auf Vorrat */
export function withoutTricks(html: string): string {
  return new HTMLRewriter()
    .on("meta", { element(e) { if (e.getAttribute("http-equiv")?.trim().toLowerCase() === "refresh") e.remove(); } })
    .on("link", { element(e) { e.remove(); } })
    .on("script", { element(e) { if (e.getAttribute("type")?.trim().toLowerCase() === "speculationrules") e.remove(); } })
    .on("[nonce]", { element(e) { e.removeAttribute("nonce"); } })
    .transform(html);
}

/** WebRTC kennt keine CSP-Regel, die der Browser beachtet */
const NO_RTC = `<script>for (const name of ["RTCPeerConnection", "webkitRTCPeerConnection"]) Object.defineProperty(window, name, { value: undefined, writable: false, configurable: false });</script>`;

/** Das Logo füllt den Rahmen; den Grund dahinter wählt die Oberfläche */
const LOGO_VIEW = "<style>html,body{margin:0!important;background:none!important}svg[data-logo]{display:block!important;width:100vw!important;height:100vh!important}</style>";

/**
 * Der Entwurf für den Rahmen der Oberfläche. Regel und Canvas stehen vor allem, was der Entwurf mitbringt;
 * dessen doctype und <head> ordnet der Browser danach richtig ein.
 */
export function buildPreview(html: string, mode: PreviewMode, nonce: string, logo = false): string {
  if (!/^[A-Za-z0-9+/=_-]+$/.test(nonce)) throw new Error("Ungültige Nonce.");
  const editing = mode === "bearbeiten";
  const policy = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${designPolicy(editing ? `'nonce-${nonce}'` : "'unsafe-inline'")}">`;
  const canvas = editing ? `<style>${CANVAS_STYLE}</style><script nonce="${nonce}">${CANVAS_SCRIPT}</script>` : NO_RTC;
  // Wie auf dem Handy: Eine Rollleiste nähme der eingestellten Breite Platz weg
  return `<!doctype html>${policy}<style>html{scrollbar-width:none}</style>${logo ? LOGO_VIEW : ""}${canvas}${withoutTricks(html)}`;
}

export function exportHtml(html: string): string { return stripIds(html); }
