import { commitSubject, type PlanTask } from "./parse";

export interface PlanNeeds {
  /** je Aufgabe die direkten Abhängigkeiten */
  needs: Record<string, string[]>;
  /** mindestens eine Braucht-Zeile und kein Fehler */
  teilbar: boolean;
  error?: string;
}

/** Wer wen braucht. Ohne Zeile braucht eine Aufgabe alle vorherigen, ein alter Plan läuft also der Reihe nach. */
export function planNeeds(tasks: PlanTask[]): PlanNeeds {
  const ids = tasks.map((t) => t.id);
  const needs: Record<string, string[]> = {};
  tasks.forEach((t, i) => { needs[t.id] = [...new Set(t.braucht ?? ids.slice(0, i))]; });
  // Pläne ohne Zeile werden nicht geprüft
  if (!tasks.some((t) => t.braucht)) return { needs, teilbar: false };
  const error = problem(tasks, needs);
  return error ? { needs, teilbar: false, error } : { needs, teilbar: true };
}

function problem(tasks: PlanTask[], needs: Record<string, string[]>): string | undefined {
  const ids = tasks.map((t) => t.id);
  const twice = ids.find((id, i) => ids.indexOf(id) !== i);
  if (twice) return `Die Kennung ${twice} ist doppelt vergeben. Jede Aufgabe braucht ihre eigene.`;
  // Erledigt heißt: der Betreff steht im Verlauf. Bei zweien mit demselben würde die zweite nie gebaut
  const subjects = new Map<string, string>();
  for (const task of tasks) {
    const subject = commitSubject(task);
    const other = subjects.get(subject);
    if (other) return `${other} und ${task.id} haben dieselbe Commit-Nachricht „${subject}“. Jede Aufgabe braucht ihre eigene, sonst gilt die zweite als schon erledigt.`;
    subjects.set(subject, task.id);
  }
  for (const task of tasks) {
    for (const name of task.braucht ?? []) {
      if (ids.includes(name)) continue;
      if (/^[A-Z]{1,3}\d+$/i.test(name)) return `${task.id} braucht ${name}, aber diese Aufgabe gibt es im Plan nicht.`;
      return `Die Braucht-Zeile bei ${task.id} ist unlesbar: „${name}“. Erlaubt sind „nichts“ oder Kennungen mit Komma, etwa „Braucht: T01, T03“.`;
    }
  }
  const circle = findCircle(ids, needs);
  if (circle) return `Die Aufgaben brauchen sich im Kreis: ${circle.join(" → ")}. So kann keine davon beginnen.`;
  return undefined;
}

function findCircle(ids: string[], needs: Record<string, string[]>): string[] | undefined {
  const done = new Set<string>();
  const path: string[] = [];
  const visit = (id: string): string[] | undefined => {
    if (path.includes(id)) return [...path.slice(path.indexOf(id)), id];
    if (done.has(id)) return undefined;
    path.push(id);
    for (const next of needs[id]) {
      const circle = visit(next);
      if (circle) return circle;
    }
    path.pop();
    done.add(id);
    return undefined;
  };
  for (const id of ids) {
    const circle = visit(id);
    if (circle) return circle;
  }
  return undefined;
}
