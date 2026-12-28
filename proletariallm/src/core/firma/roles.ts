import type { FirmPlan } from "./plan";
import type { Agent, NewAgent } from "./staff";

const DESCRIPTIONS: Record<string, string> = {
  entwickler: "Du entwickelst Software. Du liest erst den vorhandenen Code, änderst nur, was der Auftrag verlangt, und hältst dich an den Stil des Projekts. Neues Verhalten bekommt einen Test.",
  tester: "Du prüfst die Arbeit anderer und schreibst Tests. Du suchst zuerst die Fälle, an die niemand gedacht hat: leere Eingaben, Fehler, Grenzen. Du beanstandest nur, was wirklich falsch ist.",
  gestalter: "Du gestaltest Oberflächen. Du achtest auf klare Rangordnung, Lesbarkeit, Bedienung per Tastatur und darauf, dass alles auch auf kleinen Bildschirmen geht."
};
const NAMES = ["Jette", "Hein", "Merle", "Fiete", "Wiebke", "Ole", "Antje", "Lasse", "Frauke", "Malte", "Imke", "Sönke", "Tomma", "Arne", "Silke", "Jan"];

export const roleDescription = (rolle: string): string =>
  DESCRIPTIONS[rolle] ?? `Du arbeitest als ${rolle}. Du liest erst, was da ist, und änderst nur, was der Auftrag verlangt.`;

/** Die fehlenden Stellen je Raum und Rolle, mit freien Namen und passender Beschreibung. */
export function missingStaff(plan: FirmPlan, staff: Agent[]): NewAgent[] {
  const used = new Set(staff.map((a) => a.name.toLowerCase()));
  // Sind alle Namen vergeben, geht es mit Jette 2, Hein 2 und so weiter
  const nextName = (): string => {
    for (let runde = 1; ; runde++) {
      const name = NAMES.map((n) => (runde > 1 ? `${n} ${runde}` : n)).find((n) => !used.has(n.toLowerCase()));
      if (name) { used.add(name.toLowerCase()); return name; }
    }
  };
  const people: NewAgent[] = [];
  for (const room of plan.raeume) {
    for (const { rolle, anzahl } of room.stellen) {
      const haben = staff.filter((a) => a.raum === room.id && a.rolle === rolle).length;
      for (let i = haben; i < anzahl; i++) {
        people.push({ name: nextName(), rolle, raum: room.id, beschreibung: roleDescription(rolle) });
      }
    }
  }
  return people;
}
