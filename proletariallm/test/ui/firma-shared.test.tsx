import { expect, test } from "bun:test";
import { isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { waitingForUser, type FirmaState } from "@/client/web/firma-state";
import { Firma, Order } from "@/client/web/ui/Firma";
import { SharedTasks, waitingFor } from "@/client/web/ui/FirmaShared";
import type { FirmaView } from "@/core/firma/firma";
import type { Job, JobStatus } from "@/core/firma/queue";
import type { UiJob } from "@/client/web/state";

const room = { id: "stuur", name: "Werkstatt", art: "workspace" as const, projekt: "/arbeit/stuur", stellen: [{ rolle: "entwickler", anzahl: 2 }] };
const person = (id: string, name: string) => ({ id, name, rolle: "entwickler", raum: "stuur", beschreibung: "Du entwickelst.", akte: { auftraege: 0, quote: null, nachbesserungen: 0 }, einwaende: [] });
const names = { jo: "Jonna", ma: "Malik" };
const plan = { datei: "plan.md", titel: "Umbau", digest: "x" };
const workspace = { repo: "/r", path: "/w", branch: "b", target: "main" };
const collector = (over: Partial<Job> = {}): Job => ({ id: "s", raum: "stuur", agent: "", auftrag: "Plan: Umbau", status: "arbeitet", runde: 1, createdAt: 1, geteilt: true, plan, stand: { erledigt: 2, gesamt: 4 }, workspace, ...over });
const part = (aufgabe: string, titel: string, status: JobStatus, agent = "", braucht: string[] = []): Job => ({ id: aufgabe, raum: "stuur", agent, auftrag: `${aufgabe} ${titel}`, status, runde: 1, createdAt: 1, teil: { von: "s", aufgabe, titel, braucht, dateien: [] } });
const parts = [part("T01", "Abhängigkeiten", "fertig", "jo"), part("T02", "Rückgängig", "prueft", "jo"), part("T03", "Suche", "arbeitet", "ma", ["T01"]), part("T04", "Oberfläche", "wartet", "", ["T01", "T03"])];
const run = (id: string): UiJob => ({ id, kind: "agent", title: id, agent: "Jonna", model: "m", prompt: "x", status: "running", startedAt: 1, endedAt: null, items: [], output: "", planned: false, stoppable: true });
const view = (auftraege: Job[]): FirmaView => ({ firma: { name: "Agentur", stil: "hell", raeume: [room] }, agenten: [person("jo", "Jonna"), person("ma", "Malik")], auftraege, projekte: {}, bekannt: [], vorschlag: null, bewerbung: null, denkt: false, pausiert: false, plaetze: 2 });
const show = (auftraege: Job[]) => renderToStaticMarkup(<Firma state={{ view: view(auftraege), jobs: [] }} error="" online send={() => undefined} onDismiss={() => undefined} onRestored={() => undefined} />);
const order = (job: Job, over: { run?: UiJob; parts?: Job[]; runs?: string[] } = {}) => renderToStaticMarkup(
  <Order job={job} who="Werkstatt" run={over.run} team={{ parts: over.parts ?? parts, names, runs: new Set(over.runs), onOpen: () => undefined }} disabled={false} onRestored={() => undefined} send={() => undefined} onBack={() => undefined} />);
const list = (items: Job[], runs: string[] = []) => renderToStaticMarkup(<SharedTasks parts={items} names={names} runs={new Set(runs)} onOpen={() => undefined} />);
const text = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");

test("die Firmenliste zeigt den Sammelauftrag einmal, mit dem Raum, und keine Teile", () => {
  const html = show([collector(), ...parts]);
  const rows = html.match(/data-order="[^"]*"/g);
  expect(rows).toEqual(['data-order="s"']);
  expect(html).toContain("<small>Werkstatt</small>");
  expect(html).not.toContain("nicht mehr hier");
});

test("Zähler zählen Teile nicht mit", () => {
  const held = [collector({ status: "angehalten" }), part("T01", "a", "angehalten", "jo"), part("T02", "b", "gescheitert", "ma")];
  expect(waitingForUser({ view: view(held), jobs: [] } as FirmaState)).toBe(1);
  const paused = view([collector({ status: "wartet" }), part("T01", "a", "wartet"), part("T02", "b", "wartet")]);
  const html = renderToStaticMarkup(<Firma state={{ view: { ...paused, pausiert: true }, jobs: [] }} error="" online send={() => undefined} onDismiss={() => undefined} onRestored={() => undefined} />);
  expect(html).toContain("Ein Auftrag wartet.");
});

test("bei der Person zählt ihr Teil als laufende Arbeit, aber nicht als eigener Auftrag", () => {
  const html = show([collector(), ...parts]);
  expect(html).toContain("T02 Rückgängig · prüft<");
  expect(html).toContain("T03 Suche · arbeitet<");
  expect(html).not.toContain("Offene Arbeit");
  const own: Job = { id: "j", raum: "stuur", agent: "jo", auftrag: "Login", status: "wartet", runde: 1, createdAt: 1 };
  expect(show([collector(), ...parts, own])).toContain("Offene Arbeit (1)");
});

test("die Aufgabenliste sagt, wer woran sitzt und worauf gewartet wird", () => {
  const shown = text(list(parts));
  expect(shown).toContain("2 arbeiten");
  expect(shown).toContain("✔ T01 Abhängigkeiten Jonna");
  expect(shown).toContain("● T02 Rückgängig Jonna · prüft");
  expect(shown).toContain("● T03 Suche Malik · arbeitet");
  expect(shown).toContain("○ T04 Oberfläche wartet auf T03");
  expect(shown).not.toContain("T01, T03");
  expect(waitingFor(parts[3], parts)).toEqual(["T03"]);
});

test("Kopfzeile zählt fertige und arbeitende Aufgaben", () => {
  const two = [part("T01", "a", "fertig", "jo"), part("T02", "b", "fertig", "jo"), part("T03", "c", "arbeitet", "jo"), part("T04", "d", "prueft", "ma")];
  expect(text(list(two))).toContain("2 von 4 fertig · 2 arbeiten");
  expect(text(list(two.slice(1, 3)))).toContain("1 von 2 fertig · 1 arbeitet");
  expect(text(list(two.slice(0, 2)))).not.toContain("arbeit");
});

test("angehalten und gescheitert stehen als Text da, Zeichen haben einen Namen", () => {
  const html = list([part("T01", "a", "angehalten", "jo"), part("T02", "b", "gescheitert", "ma"), part("T03", "c", "fertig", "jo"), part("T04", "d", "arbeitet", "jo"), part("T05", "e", "wartet")]);
  const shown = text(html);
  expect(shown).toContain("Jonna · angehalten");
  expect(shown).toContain("Malik · gescheitert");
  expect(shown).toContain("T05 e wartet");
  for (const name of ["fertig", "arbeitet", "wartet", "gescheitert", "angehalten"]) expect(html).toContain(`role="img" aria-label="${name}"`);
});

/** Alle Knöpfe im Baum; SharedTasks benutzt keine Hooks */
function buttons(node: ReactNode): Array<{ onClick: () => void }> {
  if (Array.isArray(node)) return node.flatMap(buttons);
  if (!isValidElement<{ children?: ReactNode; onClick: () => void }>(node)) return [];
  return [...(node.type === "button" ? [node.props] : []), ...buttons(node.props.children)];
}

test("nur eine Aufgabe mit Verlauf ist ein Knopf und öffnet ihn", () => {
  const opened: string[] = [];
  const found = buttons(SharedTasks({ parts, names, runs: new Set(["T03"]), onOpen: (id) => opened.push(id) }));
  expect(found).toHaveLength(1);
  found[0].onClick();
  expect(opened).toEqual(["T03"]);
  expect(list(parts)).not.toContain("<button");
});

test("der Sammelauftrag zeigt die Aufgaben und trägt die Entscheidungen", () => {
  const working = order(collector());
  expect(working).toContain("T04");
  expect(working).toContain(">Anhalten<");
  expect(working).not.toContain("Workspace wird vorbereitet");
  expect(order(collector({ status: "zur_abnahme" }))).toContain(">Abnehmen<");
  expect(order(collector({ status: "angehalten" }))).toContain(">Fortsetzen<");
  expect(order(collector({ status: "gescheitert" }))).toContain(">Zurückgeben<");
  expect(order(collector({ status: "wartet" }))).not.toContain("Vorziehen");
});

test("ein Teil hat keine Entscheidungen und keinen Anhalten-Knopf", () => {
  for (const status of ["arbeitet", "wartet", "angehalten", "gescheitert"] as const) {
    const html = order({ ...part("T03", "Suche", status, "ma"), workspace }, { run: run("T03") });
    for (const label of ["Abnehmen", "Verwerfen", "Fortsetzen", "Zurückgeben", "Vorziehen", "Anhalten", "Workspace wird vorbereitet"]) expect(html).not.toContain(label);
    expect(html).toContain("Zurück zum Plan");
    expect(html).toContain('aria-label="Verlauf"');
  }
});

test("die Kopfzeile zählt wie der Sammelauftrag alle Aufgaben des Plans", () => {
  expect(text(order(collector({ stand: { erledigt: 3, gesamt: 5 } })))).toContain("3 von 5 fertig · 2 arbeiten");
});
