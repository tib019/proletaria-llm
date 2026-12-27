import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { UiAnalysis } from "@/client/web/state";
import { TextCheck } from "@/client/web/ui/Analysis";
import { ArticleList, ClusterList, databaseStep, Problem } from "@/client/web/ui/Archive";
import { certainty, safeUrl } from "@/client/web/ui/labels";
import { Sidebar } from "@/client/web/ui/Sidebar";

const none = () => undefined;
const DONE: UiAnalysis = {
  text: "Text", running: false, startedAt: 0, phase: null, outcome: "done", error: "", raw: "", frames: ["Wir gegen die"], topics: [], redFlags: ["Dringlichkeit"], sentiment: "negativ",
  narratives: [{ label: "Nahverkehr", confidence: 0.9, evidence: "auf ganzer Linie", counter: { text: "Gegenrede", facts: ["Fakt"], claimed: ["https://erfunden.example"], archive: [{ text: "Artikel", url: "https://echt.example/a", source: "nd", timestamp: null }] } }]
};
const check = (analysis: UiAnalysis | null, blocked?: string) => renderToStaticMarkup(<TextCheck analysis={analysis} blocked={blocked} send={none} />);

test("Ergebnis: Narrativ, Beleg, Warnzeichen und Sicherheit in Worten", () => {
  const page = check(DONE);
  for (const text of ["Nahverkehr", "auf ganzer Linie", "Dringlichkeit", "Modell ist sich sicher", "Gegenrede"]) expect(page).toContain(text);
  expect(page).not.toContain("0.9");
});
test("Modellquellen sind ungeprüft und kein Link, Archivartikel sind verlinkt", () => {
  const page = check(DONE);
  expect(page).toContain("Vom Modell genannt, ungeprüft");
  expect(page).not.toContain('href="https://erfunden.example');
  expect(page).toMatch(/<a[^>]*href="https:\/\/echt\.example\/a"[^>]*rel="noreferrer"/);
});
test("laufend, angehalten, gescheitert und gesperrt", () => {
  expect(check({ ...DONE, running: true, outcome: null, phase: "gegennarrative" })).toContain("Anhalten");
  expect(check({ ...DONE, outcome: "stopped" })).toContain("Angehalten");
  expect(check({ ...DONE, narratives: [], outcome: "failed", error: "Das Modell antwortet nicht.", raw: "Roh" })).toMatch(/Das Modell antwortet nicht\.[\s\S]*Roh/);
  expect(check(null, "Der Agent arbeitet noch.")).toMatch(/Der Agent arbeitet noch\./);
  expect(check({ ...DONE, narratives: [] })).toContain("Keine Narrative gefunden");
});
test("fremde Inhalte bleiben Text", () => {
  const page = renderToStaticMarkup(<ArticleList articles={[{ text: "<img src=x>", url: "javascript:alert(1)", source: "x", timestamp: "2026-12-19T10:00:00Z" }]} />);
  expect(page).toContain("&lt;img");
  expect(page).not.toContain("javascript:");
  expect([safeUrl("https://a.de"), safeUrl("JavaScript:1"), safeUrl(""), safeUrl("//a.de")]).toEqual(["https://a.de", undefined, undefined, undefined]);
});
test("Cluster behaupten keine Absprache", () => {
  const page = renderToStaticMarkup(<ClusterList clusters={[{ narrative: "Verkehr", cluster_size: 6, sample_accounts: ["nachrichten:taz"] }]} />);
  for (const text of ["Verkehr", "6 Medien", "taz", "kein Beleg für Absprachen"]) expect(page).toContain(text);
  expect(page).not.toContain("nachrichten:");
});
test("Datenbank aus: Erklärung und Startknopf, sonst nur Erklärung", () => {
  expect(renderToStaticMarkup(<Problem reason="database" message="Die Datenbank läuft nicht." onStart={none} />)).toContain("Datenbank starten");
  expect(renderToStaticMarkup(<Problem reason="missing" message="anti-ki ist nicht eingerichtet." onStart={none} />)).not.toContain("Datenbank starten");
});
test("Sicherheit in Worten, Bereich in der Navigation", () => {
  expect([certainty(0.8), certainty(0.5), certainty(0.2), certainty(null)]).toEqual(["sicher", "eher sicher", "unsicher", "ohne Angabe"]);
  const nav = renderToStaticMarkup(<Sidebar view="analysis" current="" projects={[]} open="" running={false} onView={none} send={none} />);
  expect(nav.indexOf("Pläne")).toBeLessThan(nav.indexOf("Analyse"));
  expect(nav.indexOf("Analyse")).toBeLessThan(nav.indexOf("Einstellungen"));
});
test("eine Absage steht im Bereich selbst", () => {
  expect(renderToStaticMarkup(<TextCheck analysis={null} refusal="Der Ordner wird gewechselt." send={none} />)).toMatch(/role="alert"[^>]*>Der Ordner wird gewechselt\./);
});
test("ohne Verbindung lässt sich nicht anhalten", () => {
  const page = renderToStaticMarkup(<TextCheck analysis={{ ...DONE, running: true, outcome: null }} online={false} send={none} />);
  expect(page).toMatch(/<button[^>]*disabled=""[^>]*>Anhalten/);
});
test("nur eine frische Antwort aus der Datenbank beendet das Warten auf sie", () => {
  const off = { reason: "database", message: "" };
  expect(databaseStep(0, "topics", { attempt: 0, failure: off })).toBe("none");
  expect(databaseStep(7, "topics", { attempt: 0, failure: off })).toBe("retry");
  expect(databaseStep(7, "topics", { attempt: 7 })).toBe("done");
  // vor dem Start geladen, aus einem früheren Versuch, oder ohne Datenbank beantwortet
  expect(databaseStep(7, "topics", { attempt: 0 })).toBe("none");
  expect(databaseStep(8, "topics", { attempt: 7 })).toBe("none");
  expect(databaseStep(7, "sources", { attempt: 7 })).toBe("none");
  expect(databaseStep(7, "search?query=x", { attempt: 7 })).toBe("none");
});
