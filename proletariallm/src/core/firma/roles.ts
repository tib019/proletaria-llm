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
  const free = NAMES.filter((n) => !used.has(n.toLowerCase()));
  let extra = 0;
  const nextName = (): string => {
    if (extra < free.length) return free[extra++];
    // Alle Namen sind vergeben: Jette 2, Hein 2, … dann Jette 3, …
    const basis = NAMES[(extra - free.length) % NAMES.length];
    const runde = Math.floor((extra - free.length) / NAMES.length) + 2;
    extra++;
    return `${basis} ${runde}`;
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
