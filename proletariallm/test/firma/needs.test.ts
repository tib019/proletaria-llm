import { expect, test } from "bun:test";
import { planNeeds } from "@/core/plan/needs";
import { parsePlan } from "@/core/plan/parse";

const F = "```";
const tasksOf = (markdown: string) => parsePlan(markdown).tasks;
/** T01, T02, … mit dem Text je Aufgabe davor */
const plan = (...bodies: string[]) => tasksOf(bodies.map((body, i) => {
  const id = `T0${i + 1}`;
  return `# ${id} – Aufgabe\n${body}\n${F}bash\ngit add ${id}.txt\n${F}\n`;
}).join("\n"));

test("ohne Zeile braucht jede Aufgabe alle vorherigen", () => {
  expect(planNeeds(plan("", "", ""))).toEqual({ needs: { T01: [], T02: ["T01"], T03: ["T01", "T02"] }, teilbar: false });
});
test("mit Braucht-Zeilen ist der Plan teilbar", () => {
  const tasks = plan("", "Braucht: nichts", "Braucht: T01, T02");
  expect(tasks.map((t) => t.braucht)).toEqual([undefined, [], ["T01", "T02"]]);
  expect(planNeeds(tasks)).toEqual({ needs: { T01: [], T02: [], T03: ["T01", "T02"] }, teilbar: true });
});
test("nur die direkten Abhängigkeiten, nicht die weitergereichten", () => {
  expect(planNeeds(plan("", "Braucht: T01", "Braucht: T02")).needs.T03).toEqual(["T02"]);
});
test("Schreibweise der Kennung ist egal, gespeichert wird die der Überschrift", () => {
  const tasks = plan("", "braucht nicht", "Braucht: t01");
  expect(tasks[1].braucht).toBeUndefined();
  expect(tasks[2].braucht).toEqual(["T01"]);
});
test("Zeile im Codeblock zählt nicht", () => {
  const tasks = plan(`${F}md\nBraucht: nichts\n${F}`);
  expect(tasks[0].braucht).toBeUndefined();
  expect(planNeeds(tasks).teilbar).toBe(false);
});
test("unbekannte Kennung", () => {
  const result = planNeeds(plan("", "Braucht: T09"));
  expect(result.error).toContain("T09");
  expect(result.error).toContain("T02");
  expect(result.teilbar).toBe(false);
});
test("Kreis", () => {
  expect(planNeeds(plan("Braucht: T02", "Braucht: T01")).error).toContain("Kreis");
});
test("Kreis über eine Aufgabe ohne Zeile", () => {
  expect(planNeeds(plan("Braucht: T02", "")).error).toContain("Kreis");
});
test("doppelte Kennung mit Braucht-Zeile", () => {
  const tasks = tasksOf("# T01 – a\nBraucht: nichts\n\n# T01 – b\n");
  expect(planNeeds(tasks).error).toContain("doppelt");
});
test("unlesbare Zeile", () => {
  const result = planNeeds(plan("Braucht: erst mal schauen"));
  expect(result.error).toContain("Braucht");
  expect(result.error).toContain("T01");
});
test("alter Plan mit doppelter Kennung bleibt ohne Fehler", () => {
  expect(planNeeds(tasksOf("# T01 – a\n\n# T01 – b\n")).error).toBeUndefined();
});
test("fett, klein oder als Listenpunkt gilt wie Braucht", () => {
  for (const line of ["**Braucht:** T01", "**Braucht**: T01", "braucht: t01", "- Braucht: T01"]) {
    expect(plan("", line)[1].braucht).toEqual(["T01"]);
  }
  expect(plan("", "**Braucht:** nichts")[1].braucht).toEqual([]);
});
test("leere Braucht-Zeile ist unlesbar", () => {
  for (const line of ["Braucht:", "**Braucht:**"]) {
    const result = planNeeds(plan("", line));
    expect(result.error).toContain("unlesbar");
    expect(result.error).toContain("T02");
    expect(result.teilbar).toBe(false);
  }
});
test("ohne Doppelpunkt direkt nach dem Wort wirkungslos", () => {
  for (const line of ["braucht nicht", "Braucht keine: Vorarbeit", "- braucht nicht: T01", "Das braucht: Zeit"]) {
    expect(plan("", line)[1].braucht).toBeUndefined();
  }
});

test("zwei Aufgaben mit demselben Commit-Betreff werden abgelehnt, auch beim Ersatz-Betreff", () => {
  const mit = (id: string, title: string, message?: string) => `# ${id} – ${title}\nBraucht: nichts\n\n${F}bash\ngit add ${id}.txt\n${message ? `git commit -m "${message}"\n` : ""}${F}\n`;
  const same = planNeeds(tasksOf([mit("T01", "Eins", "test: gleich"), mit("T02", "Zwei", "test: gleich")].join("\n")));
  expect(same.teilbar).toBe(false);
  for (const text of ["T01", "T02", "test: gleich"]) expect(same.error).toContain(text);
  const ersatz = planNeeds(tasksOf([mit("T01", "Eins", "feat: T02 Zwei"), mit("T02", "Zwei")].join("\n")));
  for (const text of ["T01", "T02", "feat: T02 Zwei"]) expect(ersatz.error).toContain(text);
  // Ohne Braucht-Zeile läuft der Plan wie bisher
  expect(planNeeds(tasksOf([mit("T01", "Eins", "x"), mit("T02", "Zwei", "x")].join("\n").replaceAll("Braucht: nichts\n", ""))).error).toBeUndefined();
});
