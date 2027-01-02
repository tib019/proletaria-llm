import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { applyFirma, waitingForUser, type FirmaMessage, type FirmaState } from "@/client/web/firma-state";
import { diffKey, Firma, followSaved, hasActiveOrder, Order, recordLabel, UnifiedDiff } from "@/client/web/ui/Firma";
import type { FirmaView } from "@/core/firma/firma";
import { OPEN_PROJECT } from "@/core/firma/plan";
import type { Job } from "@/core/firma/queue";

const room = { id: "stuur", name: "Stuur", art: "workspace" as const, projekt: "/arbeit/stuur", stellen: [{ rolle: "entwickler", anzahl: 1 }] };
const jette = { id: "aaaaaaaa", name: "Jette", rolle: "entwickler", raum: "stuur", beschreibung: "Du entwickelst.", akte: { auftraege: 2, quote: null, nachbesserungen: 1 }, einwaende: ["Test fehlt"] };
const job = (over: Partial<Job> = {}): Job => ({ id: "j1", raum: "stuur", agent: jette.id, auftrag: "Login bauen", status: "wartet", runde: 1, createdAt: 1, ...over });
const view = (over: Partial<FirmaView> = {}): FirmaView => ({ firma: { name: "Agentur", stil: "hell", raeume: [room] }, agenten: [jette], auftraege: [], projekte: {}, bekannt: ["/arbeit/stuur"], vorschlag: null, bewerbung: null, denkt: false, pausiert: false, ...over });
const page = (state: FirmaState | null, over: { hint?: string; error?: string; returned?: FirmaMessage } = {}) => renderToStaticMarkup(<Firma state={state} error="" online send={() => undefined} onDismiss={() => undefined} onRestored={() => undefined} {...over} />);
const show = (over: Partial<FirmaView> = {}) => page({ view: view(over), jobs: [] });

test("ohne Firma steht nur die Einrichtung da", () => {
  const html = show({ firma: null, agenten: [] });
  expect(html).toContain("Firma einrichten");
  expect(html).not.toContain("Einstellen");
});
test("Leute zeigen ihren echten Zustand und eine ehrliche Akte", () => {
  expect(show()).toContain(">frei<");
  expect(show({ auftraege: [job({ status: "prueft" })] })).toContain(">prüft<");
  expect(show()).toContain("zu wenig Daten");
  expect(recordLabel({ auftraege: 5, quote: 0.8, nachbesserungen: 2 })).toBe("5 Aufträge · 80 % bestanden · 2 Nachbesserungen");
  expect(recordLabel({ auftraege: 0, quote: null, nachbesserungen: 0 })).toBe("noch keine Aufträge");
});
test("Vorschau: offenes Projekt und besetzter Raum sperren das Übernehmen", () => {
  const html = show({ vorschlag: { plan: { name: "Neu", stil: "hell", raeume: [{ ...room, id: "web", name: "Web", projekt: OPEN_PROJECT }] }, diff: { added: ["web"], removed: ["stuur"], changed: [] }, besetzt: ["stuur"] } });
  expect(html).toContain("Projekt für Web");
  expect(html).toContain("Wohin mit den Leuten aus Stuur?");
  expect(html).toContain("fällt weg");
  expect(html).toMatch(/<button class="primary" disabled="">Übernehmen/);
  expect(html).not.toContain(OPEN_PROJECT);
});
test("nach dem Neustart steht da, dass Aufträge warten", () => {
  const html = show({ pausiert: true, auftraege: [job()] });
  expect(html).toContain("Ein Auftrag wartet.");
  expect(html).toContain("Weiterarbeiten");
});
test("während ein Auftrag läuft, gibt es keine Vorschläge, und es steht da, warum", () => {
  const html = show({ auftraege: [job({ status: "arbeitet" })] });
  expect(html.match(/Vorschläge gibt es erst/g)).toHaveLength(2);
  expect(html.match(/disabled="">Vorschlag holen/g)).toHaveLength(2);
  expect(show()).not.toContain("Vorschläge gibt es erst");
});
test("abgelehnte Texte stehen wieder in ihrem Feld", () => {
  const back = (returned: FirmaMessage) => page({ view: view(), jobs: [] }, { returned });
  expect(back({ type: "firma_propose", wunsch: "mein Wunsch" })).toMatch(/Was soll sich ändern\?<textarea[^>]*>mein Wunsch</);
  expect(back({ type: "firma_search", satz: "meine Suche" })).toMatch(/Wen suchst du\?<textarea[^>]*>meine Suche</);
  for (const an of [room.id, jette.id]) expect(back({ type: "firma_assign", an, auftrag: "mein Auftrag" })).toMatch(/Was ist zu tun\?<textarea[^>]*>mein Auftrag</);
  expect(back({ type: "firma_assign", an: "anderswo", auftrag: "mein Auftrag" })).not.toContain("mein Auftrag");
});
const order = (over: Partial<Job>, returned?: FirmaMessage) => renderToStaticMarkup(<Order job={job(over)} who="Jette" disabled={false} returned={returned} onRestored={() => undefined} send={() => undefined} onBack={() => undefined} />);
test("abgelehnte Rückmeldung steht wieder im Auftrag", () => {
  expect(order({ status: "gescheitert" }, { type: "firma_back", id: "j1", text: "meine Rückmeldung" })).toContain(">meine Rückmeldung</textarea>");
  expect(order({ status: "gescheitert" }, { type: "firma_back", id: "j2", text: "fremd" })).not.toContain("fremd");
});
test("schon während der Vorbereitung lässt sich anhalten", () => {
  expect(order({ status: "arbeitet" })).toMatch(/Der Workspace wird vorbereitet …[\s\S]*<button[^>]*>Anhalten/);
});
test("Hinweis und Fehler sind sichtbar", () => {
  expect(page(null, { hint: "in einem anderen Fenster" })).toContain("in einem anderen Fenster");
  expect(page({ view: view(), jobs: [] }, { error: "Geht nicht" })).toMatch(/role="alert">Geht nicht/);
});
test("Diff: Kopfzeilen sind keine Änderungen, HTML bleibt Text", () => {
  const html = renderToStaticMarkup(<UnifiedDiff text={"--- a/x\n+++ b/x\n-alt\n+<b>neu</b>"} />);
  expect(html.match(/line add/g)).toHaveLength(1);
  expect(html.match(/line del/g)).toHaveLength(1);
  expect(html).toContain("&lt;b&gt;neu");
});
test("Stand: Verlauf je Auftrag, neue Runde ersetzt die alte, Zähler für offene Entscheidungen", () => {
  const run = { id: "j1", kind: "agent" as const, title: "x", agent: "Jette", model: "m", prompt: "x", status: "running" as const, startedAt: 1, endedAt: null, items: [], output: "", planned: false, stoppable: true };
  let state = applyFirma(null, { type: "firma", state: { view: view(), jobs: [] } });
  state = applyFirma(state, { type: "firma_run", event: { type: "job", job: run } });
  state = applyFirma(state, { type: "firma_run", event: { type: "job_step", id: "j1", step: { type: "text", text: "Hallo" } } });
  expect(state!.jobs[0].items).toMatchObject([{ text: "Hallo" }]);
  state = applyFirma(state, { type: "firma_run", event: { type: "job", job: run } });
  expect(state!.jobs).toHaveLength(1);
  expect(state!.jobs[0].items).toEqual([]);
  state = applyFirma(state, { type: "firma_view", view: view({ auftraege: [job({ status: "zur_abnahme" }), job({ id: "j2", status: "fertig" }), job({ id: "j3" })] }) });
  expect(waitingForUser(state)).toBe(1);
  expect(state!.jobs).toHaveLength(1);
});
test("Diff: im Hunk zählen --- und +++ als Änderung, bis die nächste Datei beginnt", () => {
  const html = renderToStaticMarkup(<UnifiedDiff text={"diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n--- Kommentar\n+++i;\ndiff --git a/y b/y\n--- a/y\n+++ b/y"} />);
  expect(html.match(/line del/g)).toHaveLength(1);
  expect(html.match(/line add/g)).toHaveLength(1);
  expect(html.match(/line head/g)).toHaveLength(7);
});
test("Diff wird nur bei echtem Wechsel neu geholt", () => {
  const workspace = { repo: "/r", path: "/w", branch: "b", target: "main" };
  const key = (over: Partial<Job> = {}) => diffKey(job({ status: "zur_abnahme", workspace: { ...workspace }, ...over }));
  expect(key()).toBe(key());
  expect(key({ bericht: "neu" })).toBe(key());
  for (const other of [{ id: "j2" }, { status: "gescheitert" as const }, { runde: 2 }, { workspace: { ...workspace, path: "/v" } }]) expect(key(other)).not.toBe(key());
  expect(key({ status: "arbeitet" })).toBe("");
  expect(key({ workspace: undefined })).toBe("");
});
test("ein aktiver Auftrag zählt schon vor dem Verlauf", () => {
  const state = (status: Job["status"]): FirmaState => ({ view: view({ auftraege: [job({ status })] }), jobs: [] });
  for (const status of ["arbeitet", "prueft", "braucht_dich"] as const) expect(hasActiveOrder(state(status))).toBe(true);
  for (const status of ["wartet", "zur_abnahme", "angehalten", "fertig"] as const) expect(hasActiveOrder(state(status))).toBe(false);
  expect(hasActiveOrder(null)).toBe(false);
});
test("jeder Raum ist nach seiner Überschrift benannt", () => {
  const html = show({ firma: { name: "A", stil: "hell", raeume: [room, { id: "pause", name: "Pause", art: "gemeinschaft" as never, stellen: [] }] } });
  for (const id of ["stuur", "pause"]) {
    expect(html).toContain(`<section aria-labelledby="firma-raum-${id}">`);
    expect(html).toContain(`<h2 id="firma-raum-${id}">`);
  }
});
test("gespeicherte Befehle kommen an, ohne Getipptes zu überschreiben", () => {
  expect(followSaved("alt", "alt", "neu")).toBe("neu");
  expect(followSaved(" bun test \n\n", "", "bun test")).toBe("bun test");
  expect(followSaved("halb getippt", "alt", "neu")).toBe("halb getippt");
});
test("Pläne: nur ein Raum mit Leuten nimmt sie an, der Fortschritt steht am Auftrag", () => {
  expect(show()).toContain("Fertigen Plan geben");
  expect(show({ agenten: [] })).not.toContain("Fertigen Plan geben");
  const plan = { datei: "plan.md", titel: "Umbau", digest: "x" };
  const planned = job({ status: "arbeitet", auftrag: "Plan: Umbau", plan, stand: { erledigt: 1, gesamt: 3, aufgabe: "T02" } });
  expect(show({ auftraege: [planned] })).toContain(">1 von 3 · T02 · arbeitet<");
  expect(order(planned)).toContain("1 von 3 · T02 · arbeitet");
});
test("je Projekt lässt sich „Prüfungen nur einzeln“ ankreuzen", () => {
  const box = (einzeln: boolean) => show({ projekte: { [room.projekt]: { einrichten: "", pruefen: [], einzeln } } });
  expect(box(false)).toContain('<input type="checkbox"/>Prüfungen nur einzeln, zum Beispiel bei festen Ports');
  expect(box(true)).toContain('<input type="checkbox" checked=""/>Prüfungen nur einzeln');
});
