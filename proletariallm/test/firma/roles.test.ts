import { expect, test } from "bun:test";
import type { FirmPlan } from "@/core/firma/plan";
import { missingStaff } from "@/core/firma/roles";

const plan: FirmPlan = { name: "A", stil: "hell", raeume: [
  { id: "stuur", name: "Stuur", art: "workspace", projekt: "/a", stellen: [{ rolle: "entwickler", anzahl: 2 }, { rolle: "tester", anzahl: 1 }] },
  { id: "web", name: "Web", art: "workspace", projekt: "/b", stellen: [{ rolle: "segler", anzahl: 20 }] }
] };

test("nur fehlende Stellen werden besetzt, jeder Name einmal", () => {
  const people = missingStaff(plan, [{ id: "aaaaaaaa", name: "Jette", rolle: "entwickler", raum: "stuur", beschreibung: "x" }]);
  expect(people.filter((p) => p.raum === "stuur").map((p) => p.rolle)).toEqual(["entwickler", "tester"]);
  expect(people).toHaveLength(22);
  expect(new Set([...people.map((p) => p.name), "Jette"]).size).toBe(23);
  expect(people.every((p) => p.beschreibung.length > 20)).toBe(true);
});
test("wer zu viel ist, wird nicht angetastet", () => {
  const crowd = ["1", "2", "3"].map((n) => ({ id: n, name: n, rolle: "tester", raum: "stuur", beschreibung: "x" }));
  expect(missingStaff({ ...plan, raeume: [plan.raeume[0]] }, crowd).map((p) => p.rolle)).toEqual(["entwickler", "entwickler"]);
});
test("auch ein Name mit Nummer wird nicht doppelt vergeben", () => {
  const all = missingStaff({ ...plan, raeume: [{ ...plan.raeume[1], stellen: [{ rolle: "segler", anzahl: 20 }] }] }, []).map((p, i) => ({ ...p, id: String(i) }));
  const more = missingStaff({ ...plan, raeume: [plan.raeume[0]] }, all).map((p) => p.name);
  expect(new Set([...all.map((p) => p.name), ...more]).size).toBe(23);
});
