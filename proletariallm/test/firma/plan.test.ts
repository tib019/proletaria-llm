import { expect, test } from "bun:test";
import { diffFirmPlan, parseFirmPlan, type FirmPlan } from "@/core/firma/plan";

const valid = () => ({
  name: "Agentur", stil: "backstein",
  raeume: [
    { id: "stuur", name: "Stuur", art: "workspace", projekt: "/p/stuur", stellen: [{ rolle: "entwickler", anzahl: 2 }] },
    { id: "treff", name: "Besprechung", art: "gemeinschaft" }
  ]
});
const errorsOf = (raw: unknown) => parseFirmPlan(raw, ["/p/stuur"]).errors.join("\n");

test("gültiger Bauplan", () => {
  const { plan, errors } = parseFirmPlan(valid(), ["/p/stuur"]);
  expect(errors).toEqual([]);
  expect(plan!.raeume[1]).toEqual({ id: "treff", name: "Besprechung", art: "gemeinschaft", stellen: [] });
});
test("unbekanntes Projekt wird abgelehnt", () => {
  expect(parseFirmPlan(valid(), []).errors).toEqual(["Raum stuur: Projekt nicht bekannt: /p/stuur."]);
});
test("nennt alle Fehler auf einmal", () => {
  const raw = valid();
  raw.stil = "neon"; raw.raeume[1].id = "stuur"; raw.raeume[0].stellen![0].anzahl = 9;
  const errors = errorsOf(raw);
  expect(errors).toContain("stil unbekannt: neon");
  expect(errors).toContain("Raum stuur: id doppelt.");
  expect(errors).toContain("Raum stuur: anzahl muss zwischen 1 und 8 liegen.");
});
test("Unsinn vom Modell wirft nicht", () => {
  for (const raw of [null, "x", [], {}, { raeume: [null, 3] }]) expect(errorsOf(raw)).not.toBe("");
  expect(errorsOf({ ...valid(), raeume: [{ id: "../x", art: "gemeinschaft" }] })).toContain("id darf nur");
});
test("Unterschied zweier Baupläne", () => {
  const old = parseFirmPlan(valid(), ["/p/stuur"]).plan as FirmPlan;
  const next: FirmPlan = { ...old, raeume: [{ ...old.raeume[0], name: "Stuur 2" }, { id: "web", name: "Web", art: "gemeinschaft", stellen: [] }] };
  expect(diffFirmPlan(old, next)).toEqual({ added: ["web"], removed: ["treff"], changed: ["stuur"] });
});
test("Objekte statt Text ergeben Meldungen, keinen Absturz", () => {
  const bad = { toString: 1 };
  const errors = errorsOf({ ...valid(), stil: bad, raeume: [{ id: "a", art: bad, stellen: [{ rolle: "x", anzahl: bad }, { rolle: "y", anzahl: true }] }] });
  expect(errors).toContain("stil unbekannt"); expect(errors).toContain("art unbekannt");
  expect(errors.match(/anzahl muss/g)).toHaveLength(2);
});
test("stellen ohne Liste wird gemeldet", () => {
  expect(errorsOf({ ...valid(), raeume: [{ id: "a", art: "gemeinschaft", stellen: { rolle: "x", anzahl: 2 } }] })).toContain("stellen muss eine Liste sein");
});
