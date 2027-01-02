import { ACTIVE, type Job, type JobStatus, type PlanStand } from "./queue";
import type { Agent } from "./staff";

/** Wer bekommt jetzt diesen Auftrag? Teile gehen an freie Personen ihres Raums. */
export function pickFor(staff: Agent[]): (job: Job, jobs: Job[], busy: ReadonlySet<string>) => string | undefined {
  return (job, jobs, busy) => {
    if (job.geteilt) return undefined;
    const teil = job.teil;
    // Beim Teil zählt eine Person, die es nicht mehr gibt, wie keine
    const owner = teil && !staff.some((a) => a.id === job.agent) ? "" : job.agent;
    const continues = Boolean(job.begonnen && owner);
    let halved: (agent: string) => boolean = () => false;
    if (teil) {
      const collector = jobs.find((j) => j.id === teil.von)?.status;
      if (collector !== "wartet" && collector !== "arbeitet") return undefined;
      const siblings = jobs.filter((j) => j.teil?.von === teil.von);
      if (!ready(job, siblings)) return undefined;
      if (siblings.some((j) => j.id !== job.id && ACTIVE.has(j.status) && overlaps(teil.dateien, j.teil!.dateien))) return undefined;
      // Im Ordner dieser Person liegt noch eine halbe Aufgabe: Eine neue würde sie wegwischen
      if (!continues) halved = (agent) => siblings.some((j) => j.id !== job.id && j.agent === agent && j.begonnen && j.status !== "fertig");
    }
    // Wer ein Teil schon begonnen hat, setzt es auch fort
    if (!teil || owner) return busy.has(owner) || halved(owner) ? undefined : owner;
    return staff.find((a) => a.raum === job.raum && a.rolle !== "tester" && !busy.has(a.id) && !halved(a.id))?.id;
  };
}

/** Status und Stand des Sammelauftrags aus seinen Teilen. */
export function sharedState(parts: Job[], staff?: Agent[]): { status: JobStatus; stand: PlanStand; bericht?: string } {
  const running = parts.filter((p) => ACTIVE.has(p.status)).map((p) => p.teil!.aufgabe);
  const stand: PlanStand = { erledigt: parts.filter((p) => p.status === "fertig").length, gesamt: parts.length, ...(running.length ? { aufgabe: running.join(", ") } : {}) };
  if (running.length) return { status: "arbeitet", stand };
  if (stand.erledigt === stand.gesamt) return { status: "zur_abnahme", stand };
  if (parts.some((p) => p.status === "angehalten")) return { status: "angehalten", stand };
  if (parts.some((p) => p.status === "wartet" && ready(p, parts)) && !(staff && stuck(parts, staff))) return { status: "wartet", stand };
  const bericht = parts.filter((p) => p.status === "gescheitert").map((p) => `${p.teil!.aufgabe} ist gescheitert:\n${p.bericht ?? ""}`).join("\n\n");
  return { status: "gescheitert", stand, ...(bericht ? { bericht } : {}) };
}

/** Ließ sich eine halbe Arbeit nicht sichern, belegt sie ihre Person. Kann deshalb niemand weitermachen? */
function stuck(parts: Job[], staff: Agent[]): boolean {
  if (!parts.some((p) => p.status === "gescheitert" && p.begonnen)) return false;
  const pick = pickFor(staff);
  const jobs = [{ id: parts[0].teil!.von, status: "wartet" } as Job, ...parts];
  return !parts.some((p) => p.status === "wartet" && pick(p, jobs, new Set()) !== undefined);
}

/** Eine gebrauchte Aufgabe ohne eigenes Teil steht schon im Projekt. */
const ready = (part: Job, siblings: Job[]): boolean =>
  part.teil!.braucht.every((id) => siblings.every((s) => s.teil!.aufgabe !== id || s.status === "fertig"));

/** Wie Windows vergleicht: Schrägstriche, Groß und klein, „./“ und der Schrägstrich am Ende zählen nicht. */
const normalize = (path: string): string => path.replaceAll("\\", "/").toLowerCase().replace(/^(\.\/)+/, "").replace(/\/+$/, "");

const everything = (path: string): boolean => path === "" || path === "." || path === "-a" || path.includes("*");

/** Ohne Dateiliste ist alles möglich; ein Ordner umfasst seinen Inhalt. */
function overlaps(one: string[], other: string[]): boolean {
  if (!one.length || !other.length) return true;
  const others = other.map(normalize);
  return one.map(normalize).some((a) => others.some((b) => everything(a) || everything(b) || a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`)));
}
