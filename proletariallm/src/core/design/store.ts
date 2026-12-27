import { mkdir, readdir, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { join, sep } from "node:path";
import { assignIds, lastId } from "./ids";

/** canvas: eine feste Fläche, auf der alles frei liegt. logo: ein einzelnes SVG */
export type DesignKind = "webseite" | "app" | "canvas" | "logo";
export interface CanvasSize { width: number; height: number }
/** Eine der Richtungen, zwischen denen noch gewählt wird; version ist die Fassung */
export interface Variant { version: number; title: string }
export interface DesignMeta { name: string; title: string; kind: DesignKind; purpose: string; createdAt: string; size?: CanvasSize; variants?: Variant[]; /** false: Das Modell sieht sich den Entwurf nicht selbst an */ check?: false }
export interface DesignSummary extends DesignMeta { updatedAt: string; versions: number }

export interface DesignStore {
  create(input: { title: string; kind: DesignKind; purpose: string; size?: CanvasSize; check?: boolean }): Promise<DesignMeta>;
  /** neueste zuerst, unlesbare fehlen */
  list(): Promise<DesignSummary[]>;
  meta(name: string): Promise<DesignMeta>;
  /** leer, solange noch nichts entworfen ist */
  read(name: string, version?: number): Promise<string>;
  /** vergibt fehlende Kennungen */
  write(name: string, html: string): Promise<void>;
  /** Nummern der Fassungen, älteste zuerst */
  versions(name: string): Promise<number[]>;
  /** Nummer der Fassung; ohne Änderung die letzte, ohne Inhalt 0 */
  saveVersion(name: string): Promise<number>;
  /** legt den alten Stand als neue Fassung an */
  restore(name: string, version: number): Promise<number>;
  /** undefined: Es ist gewählt */
  setVariants(name: string, variants: Variant[] | undefined): Promise<void>;
  /** Der Entwurf ist wieder leer, der Stand bleibt als Fassung */
  clear(name: string): Promise<void>;
}

const NAME = /^[a-z0-9][a-z0-9-]{0,48}$/;
const DEVICE = /^(con|prn|aux|nul|com\d|lpt\d)$/;
const MAX_SLUG = 40;

export function slug(title: string): string {
  const plain = title.toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+/, "").slice(0, MAX_SLUG).replace(/-+$/, "");
  return DEVICE.test(plain) ? `entwurf-${plain}` : plain || "entwurf";
}

const isVariants = (value: unknown): value is Variant[] => Array.isArray(value) && value.length > 0
  && value.every((v: Partial<Variant> | null) => Number.isInteger(v?.version) && typeof v?.title === "string");
const side = (value: unknown) => typeof value === "number" && Number.isInteger(value) && value >= 64 && value <= 4000;
const isSize = (size: unknown): size is CanvasSize => typeof size === "object" && size !== null && side((size as CanvasSize).width) && side((size as CanvasSize).height);

export function blankCanvas(title: string, { width, height }: CanvasSize): string {
  const text = title.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${text}</title>
<style>body{margin:0;font-family:system-ui,sans-serif}</style>
</head>
<body>
<main data-flaeche style="position:relative;width:${width}px;height:${height}px;overflow:hidden;background:#ffffff">
</main>
</body>
</html>
`;
}

const versionFile = (version: number) => `${String(version).padStart(3, "0")}.html`;
const code = (error: unknown) => (error as NodeJS.ErrnoException).code;

export function createDesignStore(cwd: string): DesignStore {
  const root = join(cwd, "design");
  /** Was zuletzt von hier geschrieben oder als Fassung gesichert wurde; weicht die Datei ab, hat jemand anders sie geändert */
  const known = new Map<string, string>();

  /** Ordner design/, aber nur, wenn er wirklich im Projekt liegt */
  async function realRoot(): Promise<string> {
    const real = await realpath(root);
    if (real !== join(await realpath(cwd), "design")) throw new Error("design/ zeigt aus dem Projekt heraus.");
    return real;
  }

  async function folder(name: string): Promise<string> {
    const missing = new Error("Entwurf nicht gefunden.");
    if (!NAME.test(name)) throw missing;
    try {
      const path = join(await realRoot(), name);
      // Kein Link: Der Name kommt aus dem Browser, das Ziel eines Links kennt niemand
      if ((await realpath(path)) !== path) throw missing;
      await stat(join(path, "design.json"));
      return path;
    } catch { throw missing; }
  }

  async function readInside(dir: string, ...file: string[]): Promise<string> {
    const real = await realpath(join(dir, ...file));
    if (!real.startsWith(dir + sep)) throw new Error("Die Datei liegt außerhalb des Entwurfs.");
    // Editoren unter Windows schreiben CRLF und manche ein BOM; das Modell sucht immer mit LF
    return (await readFile(real, "utf8")).replace(/^\ufeff/, "").replace(/\r\n/g, "\n");
  }

  async function replaceFile(path: string, text: string): Promise<void> {
    const temporary = `${path}.${crypto.randomUUID()}.tmp`;
    await writeFile(temporary, text, "utf8");
    await rename(temporary, path);
  }

  async function versions(dir: string): Promise<number[]> {
    const files = await readdir(join(dir, "fassungen")).catch(() => [] as string[]);
    return files.flatMap((file) => (/^\d{3,}\.html$/.test(file) ? [Number.parseInt(file, 10)] : [])).sort((a, b) => a - b);
  }

  const usedId = ({ lastId: last }: { lastId?: unknown }) => (typeof last === "number" && Number.isSafeInteger(last) ? last : 0);
  async function current(dir: string): Promise<string> {
    try {
      const html = await readInside(dir, "entwurf.html");
      // Im Editor Eingefügtes hat noch keine Kennung und wäre sonst weder wählbar noch mitgezählt
      return assignIds(html, usedId(JSON.parse(await readInside(dir, "design.json"))));
    }
    catch (error) { if (code(error) === "ENOENT") return ""; throw error; }
  }

  async function readMeta(dir: string, name: string): Promise<DesignMeta> {
    const { title, kind, purpose, createdAt, size, variants, check } = JSON.parse(await readInside(dir, "design.json")) as Partial<DesignMeta>;
    if (typeof title !== "string" || (kind !== "webseite" && kind !== "app" && kind !== "logo" && !(kind === "canvas" && isSize(size)))) throw new Error("design.json ist unlesbar.");
    return { name, title, kind, purpose: typeof purpose === "string" ? purpose : "", createdAt: typeof createdAt === "string" ? createdAt : "", ...(kind === "canvas" && size ? { size: { width: size.width, height: size.height } } : {}), ...(isVariants(variants) ? { variants } : {}), ...(check === false ? { check } : {}) };
  }

  const store: DesignStore = {
    async create({ title, kind, purpose, size, check }) {
      if (kind === "canvas" && !isSize(size)) throw new Error("Die Größe braucht 64 bis 4000 Pixel je Seite.");
      await mkdir(root, { recursive: true });
      const parent = await realRoot();
      const base = slug(title);
      for (let i = 1; ; i += 1) {
        const name = i === 1 ? base : `${base}-${i}`;
        try { await mkdir(join(parent, name)); }
        catch (error) { if (code(error) === "EEXIST") continue; throw error; }
        const meta: DesignMeta = { name, title, kind, purpose, createdAt: new Date().toISOString(), ...(kind === "canvas" ? { size } : {}), ...(check === false ? { check } : {}) };
        await replaceFile(join(parent, name, "design.json"), `${JSON.stringify(meta, null, 2)}\n`);
        return meta;
      }
    },
    async list() {
      const names = await readdir(root).catch(() => [] as string[]);
      const all = await Promise.all(names.map(async (name): Promise<DesignSummary | undefined> => {
        try {
          const dir = await folder(name);
          const meta = await readMeta(dir, name);
          const changed = await stat(join(dir, "entwurf.html")).then((s) => s.mtime.toISOString(), () => meta.createdAt);
          return { ...meta, updatedAt: changed, versions: (await versions(dir)).length };
        } catch { return undefined; }
      }));
      return all.filter((d): d is DesignSummary => d !== undefined).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },
    async meta(name) { return readMeta(await folder(name), name); },
    async read(name, version) {
      const dir = await folder(name);
      if (version === undefined) return current(dir);
      if (!(await versions(dir)).includes(version)) throw new Error("Fassung nicht gefunden.");
      return readInside(dir, "fassungen", versionFile(version));
    },
    async write(name, html) {
      const dir = await folder(name);
      const before = await current(dir);
      if (before && known.has(name) && known.get(name) !== before) await store.saveVersion(name);
      // Eine Kennung kommt nie wieder, sonst zeigte eine alte Auswahl auf ein anderes Element
      const file = join(dir, "design.json");
      const meta = JSON.parse(await readInside(dir, "design.json")) as DesignMeta & { lastId?: unknown };
      const used = Math.max(usedId(meta), lastId(before));
      const next = assignIds(html.replace(/\r\n/g, "\n"), used);
      await replaceFile(file, `${JSON.stringify({ ...meta, lastId: Math.max(used, lastId(next)) }, null, 2)}\n`);
      await replaceFile(join(dir, "entwurf.html"), next);
      known.set(name, next);
    },
    async versions(name) { return versions(await folder(name)); },
    async saveVersion(name) {
      const dir = await folder(name);
      const html = await current(dir);
      if (!html) return 0;
      await mkdir(join(dir, "fassungen"), { recursive: true });
      if ((await realpath(join(dir, "fassungen"))) !== join(dir, "fassungen")) throw new Error("fassungen/ zeigt aus dem Entwurf heraus.");
      for (;;) {
        const last = (await versions(dir)).at(-1) ?? 0;
        if (last && (await store.read(name, last)) === html) { known.set(name, html); return last; }
        // „wx“ schreibt nur neu: Ein zweites Programm am selben Ordner kann dieselbe Nummer gewählt haben
        try { await writeFile(join(dir, "fassungen", versionFile(last + 1)), html, { encoding: "utf8", flag: "wx" }); }
        catch (error) { if (code(error) === "EEXIST") continue; throw error; }
        known.set(name, html);
        return last + 1;
      }
    },
    async restore(name, version) {
      const old = await store.read(name, version);
      // Was seit der letzten Fassung von Hand geändert wurde, ginge sonst verloren
      await store.saveVersion(name);
      await store.write(name, old);
      return store.saveVersion(name);
    },
    async setVariants(name, variants) {
      const dir = await folder(name);
      const meta = JSON.parse(await readInside(dir, "design.json")) as DesignMeta;
      await replaceFile(join(dir, "design.json"), `${JSON.stringify({ ...meta, variants }, null, 2)}\n`);
    },
    async clear(name) {
      await store.saveVersion(name);
      known.delete(name);
      await rm(join(await folder(name), "entwurf.html"), { force: true });
    }
  };
  return store;
}
