export const ROOM_KINDS = ["workspace", "gemeinschaft"] as const;
export const STYLES = ["backstein", "hell", "werkstatt"] as const;
export const MAX_ROOMS = 20;
export const MAX_PER_ROLE = 8;
/** Steht im Vorschlag für ein Projekt, das der Nutzer erst noch auswählt. */
export const OPEN_PROJECT = "(offen)";

export interface Position { rolle: string; anzahl: number }
export interface Room { id: string; name: string; art: (typeof ROOM_KINDS)[number]; projekt?: string; stellen: Position[] }
export interface FirmPlan { name: string; stil: (typeof STYLES)[number]; raeume: Room[] }
export interface FirmDiff { added: string[]; removed: string[]; changed: string[] }

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
/** String() stürzt bei manchen Objekten ab, und das Modell liefert alles Mögliche. */
const show = (v: unknown): string => (typeof v === "string" ? v : JSON.stringify(v) ?? "fehlt");
const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

export function parseFirmPlan(raw: unknown, projects: string[]): { plan?: FirmPlan; errors: string[] } {
  if (!isObject(raw)) return { errors: ["Der Bauplan ist kein Objekt."] };
  const errors: string[] = [];
  const name = text(raw.name);
  if (!name) errors.push("name fehlt.");
  const stil = STYLES.find((s) => s === raw.stil);
  if (!stil) errors.push(`stil unbekannt: ${show(raw.stil)}. Erlaubt: ${STYLES.join(", ")}.`);
  const list = Array.isArray(raw.raeume) ? raw.raeume : [];
  if (list.length === 0) errors.push("raeume ist leer.");
  if (list.length > MAX_ROOMS) errors.push(`Höchstens ${MAX_ROOMS} Räume.`);
  const seen = new Set<string>();
  const raeume = list.map((item: unknown, i): Room => {
    const room = isObject(item) ? item : {};
    const id = text(room.id);
    const at = `Raum ${id || i + 1}`;
    if (!/^[a-z0-9-]{1,40}$/.test(id)) errors.push(`${at}: id darf nur a-z, 0-9 und - enthalten.`);
    if (seen.has(id)) errors.push(`${at}: id doppelt.`);
    seen.add(id);
    const art = ROOM_KINDS.find((k) => k === room.art);
    if (!art) errors.push(`${at}: art unbekannt: ${show(room.art)}.`);
    const projekt = text(room.projekt) || undefined;
    if (art === "workspace" && !projekt) errors.push(`${at}: projekt fehlt.`);
    if (projekt && !projects.includes(projekt)) errors.push(`${at}: Projekt nicht bekannt: ${projekt}.`);
    if (room.stellen !== undefined && !Array.isArray(room.stellen)) errors.push(`${at}: stellen muss eine Liste sein.`);
    const stellen = (Array.isArray(room.stellen) ? room.stellen : []).map((p: unknown): Position => {
      const rolle = isObject(p) ? text(p.rolle) : "";
      const anzahl = isObject(p) && typeof p.anzahl === "number" ? p.anzahl : NaN;
      if (!rolle) errors.push(`${at}: rolle fehlt.`);
      if (!Number.isInteger(anzahl) || anzahl < 1 || anzahl > MAX_PER_ROLE) errors.push(`${at}: anzahl muss zwischen 1 und ${MAX_PER_ROLE} liegen.`);
      return { rolle, anzahl };
    });
    return { id, name: text(room.name) || id, art: art ?? "gemeinschaft", ...(projekt ? { projekt } : {}), stellen };
  });
  return errors.length || !stil ? { errors } : { plan: { name, stil, raeume }, errors: [] };
}

export function diffFirmPlan(old: FirmPlan, next: FirmPlan): FirmDiff {
  const before = new Map(old.raeume.map((r) => [r.id, JSON.stringify(r)]));
  const after = new Map(next.raeume.map((r) => [r.id, JSON.stringify(r)]));
  return {
    added: [...after.keys()].filter((id) => !before.has(id)),
    removed: [...before.keys()].filter((id) => !after.has(id)),
    changed: [...after.keys()].filter((id) => before.has(id) && before.get(id) !== after.get(id))
  };
}
