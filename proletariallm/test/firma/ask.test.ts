import { expect, test } from "bun:test";
import { jsonIn, proposeAgent, proposeFirm, type Ask } from "@/core/firma/ask";
import { OPEN_PROJECT, type FirmPlan } from "@/core/firma/plan";

const projects = ["C:/arbeit/stuur", "C:/arbeit/web"];
const room = (over: object = {}) => ({ id: "stuur", name: "Stuur", art: "workspace", projekt: "P1", stellen: [{ rolle: "entwickler", anzahl: 1 }], ...over });
const firm = (...raeume: object[]) => JSON.stringify({ name: "Agentur", stil: "backstein", raeume });
function scripted(...answers: string[]) {
  const prompts: string[] = [];
  const ask: Ask = async (_system, prompt) => { prompts.push(prompt); return answers[prompts.length - 1]; };
  return { ask, prompts };
}

test("JSON wird auch aus Text und Codezaun gelesen", () => {
  expect(jsonIn('Gern!\n```json\n{"a": {"b": 1}}\n```\nFertig.')).toEqual({ a: { b: 1 } });
  expect(jsonIn("kein JSON")).toBeUndefined();
  expect(jsonIn('{"a": ')).toBeUndefined();
});
test("aus der Kennung wird der bekannte Ordner", async () => {
  const { ask, prompts } = scripted(firm(room()));
  const plan = await proposeFirm(ask, { wunsch: "Eine Agentur", projects });
  expect(plan.raeume[0].projekt).toBe(projects[0]);
  expect(prompts[0]).toContain("P2: web (C:/arbeit/web)");
});
test("erfundene Projekte bleiben offen und werden nie zum Pfad", async () => {
  for (const projekt of ["?", "P9", "P0", "C:/erfunden", undefined]) {
    const plan = await proposeFirm(scripted(firm(room({ projekt }))).ask, { wunsch: "x", projects });
    expect(plan.raeume[0].projekt).toBe(OPEN_PROJECT);
  }
});
test("ein ungültiger Vorschlag geht genau einmal mit den Fehlern zurück", async () => {
  const good = scripted(firm(room({ stellen: [{ rolle: "entwickler", anzahl: 99 }] })), firm(room()));
  expect((await proposeFirm(good.ask, { wunsch: "x", projects })).raeume).toHaveLength(1);
  expect(good.prompts[1]).toContain("Daran ist falsch");
  const bad = scripted("nein", "immer noch nein", firm(room()));
  await expect(proposeFirm(bad.ask, { wunsch: "x", projects })).rejects.toThrow("keinen brauchbaren Vorschlag");
  expect(bad.prompts).toHaveLength(2);
});
test("die bestehende Firma geht mit Kennungen statt Pfaden ans Modell", async () => {
  const current = { name: "Agentur", stil: "hell", raeume: [room({ projekt: projects[1] })] } as FirmPlan;
  const { ask, prompts } = scripted(firm(room({ projekt: "P2" })));
  await proposeFirm(ask, { wunsch: "mehr", current, projects });
  expect(prompts[0]).toContain('"projekt":"P2"');
});
test("Einstellen: Vorschlag wird geprüft und nachgebessert", async () => {
  const raeume = [room(), { id: "treff", name: "Treff", art: "gemeinschaft", stellen: [] }] as FirmPlan["raeume"];
  const person = { name: "Jette", rolle: "Tester", raum: "stuur", beschreibung: "Du prüfst." };
  const { ask, prompts } = scripted(JSON.stringify({ ...person, name: "Hein", raum: "treff" }), JSON.stringify(person));
  expect(await proposeAgent(ask, { satz: "jemand für Tests", raeume, namen: ["Hein"] })).toEqual({ ...person, rolle: "tester" });
  expect(prompts[1]).toContain("schon vergeben: Hein");
  expect(prompts[1]).toContain("raum unbekannt: treff");
});
test("abgeschriebene Platzhalter führen zu genau einer Nachfrage", async () => {
  for (const kopie of [firm(room({ name: "<Name des Raums>" })), JSON.stringify({ ...JSON.parse(firm(room())), name: "<Name der Firma>" })]) {
    const { ask, prompts } = scripted(kopie, firm(room()));
    expect((await proposeFirm(ask, { wunsch: "x", projects })).raeume[0].name).toBe("Stuur");
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toContain("Platzhalter");
  }
  const person = { name: "Jette", rolle: "tester", raum: "stuur", beschreibung: "Du prüfst." };
  for (const over of [{ name: "<Vorname>" }, { rolle: "<rolle>" }]) {
    const { ask, prompts } = scripted(JSON.stringify({ ...person, ...over }), JSON.stringify(person));
    expect(await proposeAgent(ask, { satz: "x", raeume: [room()] as FirmPlan["raeume"], namen: [] })).toEqual(person);
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toContain("Platzhalter");
  }
});
