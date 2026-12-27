/**
 * Hochgeladene Plugins und Skills. Der Inhalt ist fremd: Nichts wird außerhalb des Zielordners geschrieben,
 * nichts Fremdes ersetzt oder gelöscht, und Programme starten nur, wenn der Nutzer es angekreuzt hat.
 */
import { realpathSync } from "node:fs";
import { lstat, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import JSZip from "jszip";
import type { ExtensionBackend, UploadedFile } from "@/client/web/server";
import type { ExtensionPreview, ExtensionProgram, InstalledExtension } from "@/client/web/state";
import { loadPlugin, type LoadedPlugin } from "@/runtime/plugins";
import { discoverMarkdownDefinitions, discoverSkills } from "@/runtime/skills";
import { parseFrontmatter } from "@/shared/frontmatter";

export interface ExtensionStore extends ExtensionBackend {
  readonly home: string;
  list(): Promise<InstalledExtension[]>;
}

const MAX_FILES = 2000;
const MAX_BYTES = 50 * 1024 * 1024;
const TTL_MS = 30 * 60_000;
const LOCK_WAIT_MS = 10_000;
const LOCK_STALE_MS = 60_000;

const DEVICE = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$) *(\.|$)/i;
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const UPLOAD_DIR = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TOO_BIG = `Der Upload ist entpackt größer als ${MAX_BYTES / 1024 / 1024} MB.`;
const TOO_MANY = `Der Upload hat mehr als ${MAX_FILES} Dateien.`;
const EXPIRED = "Dieser Upload ist abgelaufen oder schon verwendet. Lade ihn noch einmal hoch.";

/** Am Ende kein Punkt: Windows schneidet ihn ab, „a.“ träfe den Ordner „a“ */
const validName = (name: unknown): name is string => typeof name === "string" && NAME.test(name) && !name.endsWith(".") && !DEVICE.test(name);
const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const foldsCase = process.platform === "win32" || process.platform === "darwin";
const sameName = (a: string, b: string) => (foldsCase ? a.toLowerCase() === b.toLowerCase() : a === b);

/** Teile eines Pfads, der im Zielordner bleibt; sonst undefined. */
function safeParts(path: string): string[] | undefined {
  if (!path || /[\x00-\x1f<>:"|?*]/.test(path)) return undefined;
  // Ein leerer erster Teil heißt absolut; „.“ und „..“ enden auf einen Punkt
  const parts = path.split("/");
  return parts.some((part) => !part || /[. ]$/.test(part) || DEVICE.test(part)) ? undefined : parts;
}

const skipped = (parts: string[]) => parts.some((part) => /^(\.git|__macosx)$/i.test(part)) || parts.at(-1) === ".DS_Store";

/** Geprüfter Pfad mit „/“, undefined für Beiwerk. */
function cleanPath(raw: string): string | undefined {
  const path = raw.replaceAll("\\", "/");
  if (skipped(path.split("/"))) return undefined;
  if (!safeParts(path)) throw new Error(`Unzulässiger Pfad im Upload: ${JSON.stringify(raw)}`);
  return path;
}

type Tree = Map<string, Uint8Array>;

/** Zählt beim Entpacken selbst mit: Der Größenangabe im ZIP wird nicht geglaubt. */
function inflate(entry: JSZip.JSZipObject, budget: number): Promise<Buffer> {
  type Stream = { on(event: string, listener: (value: never) => void): Stream; pause(): void; resume(): void };
  const stream = (entry as unknown as { internalStream(type: "uint8array"): Stream }).internalStream("uint8array");
  return new Promise((done, fail) => {
    const chunks: Uint8Array[] = [];
    let size = 0;
    stream
      .on("data", (chunk: Uint8Array) => {
        size += chunk.length;
        if (size <= budget) { chunks.push(chunk); return; }
        stream.pause();
        chunks.length = 0;
        fail(new Error(TOO_BIG));
      })
      .on("error", () => fail(new Error("Die ZIP-Datei ist beschädigt.")))
      .on("end", () => done(Buffer.concat(chunks)))
      .resume();
  });
}

async function unzip(bytes: Uint8Array): Promise<Array<[string, (budget: number) => Promise<Uint8Array>]>> {
  const zip = await JSZip.loadAsync(bytes).catch(() => { throw new Error("Die ZIP-Datei lässt sich nicht lesen."); });
  return Object.values(zip.files).flatMap((entry): Array<[string, (budget: number) => Promise<Uint8Array>]> => {
    // JSZip räumt „..“ selbst weg; geprüft wird der Name, wie er im Archiv steht
    const raw = (entry as { unsafeOriginalName?: string }).unsafeOriginalName ?? entry.name;
    if ((Number(entry.unixPermissions ?? 0) & 0o170000) === 0o120000) throw new Error(`Verknüpfungen sind im ZIP nicht erlaubt: ${JSON.stringify(raw)}`);
    return entry.dir ? [] : [[raw, (budget) => inflate(entry, budget)]];
  });
}

async function readUpload(files: UploadedFile[]): Promise<Tree> {
  const zipped = files.length === 1 && /\.zip$/i.test(files[0].path);
  const entries = zipped
    ? await unzip(files[0].bytes)
    : files.map(({ path, bytes }): [string, (budget: number) => Promise<Uint8Array>] => [path, async () => bytes]);
  const kept = entries.flatMap(([raw, read]) => { const path = cleanPath(raw); return path === undefined ? [] : [{ path, read }]; });
  if (kept.length > MAX_FILES) throw new Error(TOO_MANY);
  const seen = new Set<string>();
  for (const { path } of kept) {
    if (seen.has(path.toLowerCase())) throw new Error(`Doppelter Pfad im Upload: ${path}`);
    seen.add(path.toLowerCase());
  }
  const tree: Tree = new Map();
  let left = MAX_BYTES;
  for (const { path, read } of kept) {
    const bytes = await read(left);
    left -= bytes.length;
    if (left < 0) throw new Error(TOO_BIG);
    tree.set(path, bytes);
  }
  return tree;
}

/** Steckt alles in einem Ordner, zählt sein Inhalt als oberste Ebene. */
function unwrap(tree: Tree): { tree: Tree; wrapper?: string } {
  const paths = [...tree.keys()];
  const top = paths[0]?.split("/")[0];
  if (!top || top.toLowerCase() === ".claude-plugin" || !paths.every((path) => path.startsWith(`${top}/`))) return { tree };
  return { tree: subtree(tree, `${top}/`), wrapper: top };
}

/** root ist leer oder endet auf „/“ */
const subtree = (tree: Tree, root: string): Tree => new Map([...tree].filter(([path]) => path.startsWith(root)).map(([path, bytes]) => [path.slice(root.length), bytes]));

async function writeTree(dir: string, tree: Tree): Promise<void> {
  const base = resolve(dir);
  await mkdir(base, { recursive: true });
  for (const [path, bytes] of tree) {
    const file = resolve(base, path);
    if (!file.startsWith(base + sep)) throw new Error(`Unzulässiger Pfad im Upload: ${JSON.stringify(path)}`);
    try {
      await mkdir(dirname(file), { recursive: true });
      // wx: Was das Dateisystem für denselben Namen hält, wird nicht überschrieben
      await writeFile(file, bytes, { flag: "wx" });
    } catch { throw new Error(`Die Datei lässt sich nicht anlegen: ${path}`); }
  }
}

const readJson = async (path: string): Promise<unknown> => {
  try { return JSON.parse(await readFile(path, "utf8")); } catch { return undefined; }
};

/** Liest das Manifest wie loadPlugin und lehnt ab, was beim Laden hinausführen oder abstürzen würde. */
async function checkedManifest(root: string): Promise<Record<string, unknown>> {
  const manifest = (await readJson(join(root, ".claude-plugin", "plugin.json"))) ?? (await readJson(join(root, "plugin.json")));
  if (!record(manifest)) throw new Error("plugin.json ist nicht lesbar.");
  for (const key of ["hooks", "mcpServers"] as const) {
    const value = manifest[key];
    if (value === undefined) continue;
    if (typeof value === "string") {
      if (!safeParts(value.replaceAll("\\", "/").replace(/^(\.\/)+/, ""))) throw new Error(`plugin.json: „${key}“ zeigt aus dem Plugin hinaus.`);
    } else if (!record(value)) throw new Error(`plugin.json: „${key}“ hat eine unbekannte Form.`);
  }
  if (manifest.description !== undefined && typeof manifest.description !== "string") throw new Error("plugin.json: „description“ muss Text sein.");
  return manifest;
}

/** Alles, was das Plugin selbst starten würde, mit ganzem Befehl. */
function programsOf(plugin: LoadedPlugin): ExtensionProgram[] {
  const broken = () => new Error("Die Hooks oder MCP-Server des Plugins sind fehlerhaft.");
  const shown = (text: string) => text.replaceAll(plugin.root, "${CLAUDE_PLUGIN_ROOT}");
  const hooks = Object.entries(plugin.hooks).flatMap(([event, matchers]) => (matchers ?? []).flatMap((matcher) => {
    if (!Array.isArray(matcher.hooks)) throw broken();
    return matcher.hooks.flatMap((hook) => {
      if (!record(hook)) throw broken();
      if (hook.type !== "command") return [];
      if (typeof hook.command !== "string") throw broken();
      return [{ what: `Hook ${event}`, command: hook.command }];
    });
  }));
  if (!record(plugin.mcpServers)) throw broken();
  const servers = Object.entries(plugin.mcpServers).map(([name, config]) => {
    if (!record(config)) throw broken();
    const { command, args = [], env = {}, url } = config;
    if (typeof (command ?? url) !== "string" || !Array.isArray(args) || !args.every((a) => typeof a === "string") || !record(env)) throw broken();
    const word = (text: string) => (/\s/.test(text) || !text ? JSON.stringify(text) : text);
    // Umgebungswerte ändern, was ein Befehl tut (NODE_OPTIONS), und gehören deshalb dazu
    const line = command ? [...Object.entries(env).map(([k, v]) => `${k}=${word(String(v))}`), word(String(command)), ...args.map(word)].join(" ") : String(url);
    return { what: `MCP ${name}`, command: shown(line) };
  });
  return [...hooks, ...servers];
}

interface Staged { name: string; dir: string }
type Found = Omit<ExtensionPreview, "token" | "replaces"> & { staged: Staged[] };

async function stagePlugin(dir: string, tree: Tree, fallback: string): Promise<Found> {
  const root = join(dir, "plugin");
  await writeTree(root, tree);
  const manifest = await checkedManifest(root);
  const name = manifest.name ?? fallback;
  if (!validName(name)) throw new Error(`Unzulässiger Name für ein Plugin: ${JSON.stringify(name)}`);
  let plugin: LoadedPlugin | undefined;
  try { plugin = await loadPlugin(root); }
  catch { throw new Error("Die Hooks oder MCP-Server des Plugins sind fehlerhaft."); }
  if (!plugin) throw new Error("Darin ist weder ein Plugin noch ein Skill.");
  try {
    return {
      kind: "plugin", names: [name], description: (manifest.description as string | undefined) ?? "",
      skills: (await discoverSkills([{ dir: plugin.skillsDir, source: "upload" }])).map((s) => s.name),
      commands: (await discoverMarkdownDefinitions([{ dir: plugin.commandsDir, source: "upload" }])).map((c) => c.name),
      agents: (await discoverMarkdownDefinitions([{ dir: plugin.agentsDir, source: "upload" }])).map((a) => a.name),
      programs: programsOf(plugin), staged: [{ name, dir: root }]
    };
  } catch (error) {
    // Was hier scheitert, verhinderte später den Start
    if ((error as NodeJS.ErrnoException).code) throw new Error("Skills, Befehle oder Agenten des Plugins sind nicht lesbar.");
    throw error;
  }
}

async function stageSkills(dir: string, tree: Tree, roots: string[], fallback: string | undefined): Promise<Found> {
  const staged: Staged[] = [];
  const descriptions: string[] = [];
  for (const root of roots) {
    const files = subtree(tree, root);
    const { data } = parseFrontmatter(Buffer.from(files.get("SKILL.md")!).toString("utf8"));
    const name = data.name || root.split("/").at(-2) || fallback;
    if (!name) throw new Error("Der SKILL.md fehlt „name:“ im Kopf.");
    if (!validName(name)) throw new Error(`Unzulässiger Name für einen Skill: ${JSON.stringify(name)}`);
    if (staged.some((s) => s.name.toLowerCase() === name.toLowerCase())) throw new Error(`Zwei Skills heißen „${name}“.`);
    const target = join(dir, "skills", name);
    await writeTree(target, files);
    staged.push({ name, dir: target });
    descriptions.push(data.description ?? "");
  }
  const names = staged.map((s) => s.name);
  return { kind: "skill", names, description: descriptions.filter(Boolean).join(" · "), skills: names, commands: [], agents: [], programs: [], staged };
}

async function stage(dir: string, files: UploadedFile[]): Promise<Found> {
  const { tree, wrapper } = unwrap(await readUpload(files));
  const paths = [...tree.keys()];
  const pluginRoots = new Set(paths.flatMap((path) => {
    const found = /^(.*\/)?\.claude-plugin\/plugin\.json$/i.exec(path);
    return found ? [found[1] ?? ""] : path.toLowerCase() === "plugin.json" ? [""] : [];
  }));
  const archive = files.length === 1 && /\.zip$/i.test(files[0].path) ? basename(files[0].path.replaceAll("\\", "/")).slice(0, -4) : undefined;
  if (pluginRoots.size > 1) throw new Error("Der Upload enthält mehrere Plugins. Lade eines davon einzeln hoch.");
  const [root] = pluginRoots;
  if (root !== undefined) return stagePlugin(dir, subtree(tree, root), root.split("/").at(-2) || wrapper || archive || "");
  const dirs = paths.flatMap((path) => (path === "SKILL.md" ? [""] : path.endsWith("/SKILL.md") ? [path.slice(0, -"SKILL.md".length)] : []));
  // Ein Skill in einem Skill gehört zum äußeren
  const skillRoots = dirs.filter((own) => !dirs.some((other) => other !== own && own.startsWith(other)));
  if (skillRoots.length === 0) throw new Error("Darin ist weder ein Plugin noch ein Skill.");
  return stageSkills(dir, tree, skillRoots, wrapper);
}

const indexFile = (home: string) => join(home, "installed.json");

/** Fehlt die Datei, ist nichts installiert. Unlesbar ist ein Fehler, damit sie niemand leer überschreibt. */
export async function readInstalled(home: string): Promise<InstalledExtension[]> {
  const file = indexFile(home);
  try {
    const list = JSON.parse(await readFile(file, "utf8")) as unknown;
    const valid = Array.isArray(list) && list.every((e) => record(e) && (e.kind === "plugin" || e.kind === "skill") && validName(e.name) && typeof e.programs === "boolean");
    if (valid) return list as InstalledExtension[];
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
  }
  throw new Error(`Das Verzeichnis der Erweiterungen ist nicht lesbar: ${file}`);
}

async function writeInstalled(home: string, list: InstalledExtension[]): Promise<void> {
  const temp = `${indexFile(home)}.${process.pid}.tmp`;
  await writeFile(temp, `${JSON.stringify(list, null, 2)}\n`);
  await rename(temp, indexFile(home));
}

const pathKey = (path: string) => {
  let real = resolve(path);
  try { real = realpathSync.native(real); } catch { /* gibt es noch nicht */ }
  return foldsCase ? real.toLowerCase() : real;
};

/** Welche Plugin-Ordner dürfen beim Start Programme ausführen? Betrifft nur die unter <home>/plugins. */
export async function programFilter(home: string): Promise<(root: string) => boolean> {
  const dir = pathKey(join(home, "plugins"));
  const list = await readInstalled(home).catch(() => undefined);
  return (root) => {
    if (!list) return pathKey(dirname(root)) !== dir && pathKey(root) !== dir;
    if (pathKey(dirname(root)) !== dir) return true;
    const name = basename(root).toLowerCase();
    return !list.some((e) => e.kind === "plugin" && !e.programs && e.name.toLowerCase() === name);
  };
}

/** Zwei Programme (je Ordner eines) sollen sich im Verzeichnis nichts überschreiben. */
async function locked<T>(home: string, job: () => Promise<T>): Promise<T> {
  await mkdir(home, { recursive: true });
  const lock = join(home, "installed.lock");
  const since = Date.now();
  for (;;) {
    try { await writeFile(lock, String(process.pid), { flag: "wx" }); break; }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
    const age = await stat(lock).then((s) => Date.now() - s.mtimeMs, () => 0);
    if (age > LOCK_STALE_MS) await rm(lock, { force: true });
    else if (Date.now() - since > LOCK_WAIT_MS) throw new Error("Ein anderes Fenster ändert gerade die Erweiterungen.");
    else await Bun.sleep(100);
  }
  try { return await job(); }
  finally { await rm(lock, { force: true }); }
}

const entryOf = async (path: string) => lstat(path).catch((error: NodeJS.ErrnoException) => { if (error.code === "ENOENT") return undefined; throw error; });

interface Pending { dir: string; expires: number; found: Found }
interface Shared { pending: Map<string, Pending>; queue: Promise<unknown> }
/** Je home einmal: Nach einem Ordnerwechsel gibt es einen neuen Store, Uploads und Reihenfolge gelten weiter. */
const shared = new Map<string, Shared>();

export function createExtensionStore(home = join(homedir(), ".proletaria"), now: () => number = Date.now): ExtensionStore {
  const key = resolve(home);
  const state = shared.get(key) ?? { pending: new Map<string, Pending>(), queue: Promise.resolve() };
  shared.set(key, state);
  const uploads = join(home, "uploads");
  const folder = (kind: InstalledExtension["kind"], name: string) => join(home, kind === "plugin" ? "plugins" : "skills", name);
  const inTurn = <T>(job: () => Promise<T>): Promise<T> => {
    const done = state.queue.then(job);
    state.queue = done.catch(() => undefined);
    return done;
  };
  const drop = (dir: string) => rm(dir, { recursive: true, force: true }).catch(() => undefined);

  async function sweep() {
    for (const { dir } of state.pending.values()) await drop(dir);
    state.pending.clear();
    // Reste anderer Programme erst nach Ablauf: Dort kann die Vorschau noch offen sein
    for (const name of await readdir(uploads).catch(() => [])) {
      if (!UPLOAD_DIR.test(name)) continue;
      const age = await stat(join(uploads, name)).then((s) => now() - s.mtimeMs, () => 0);
      if (age > TTL_MS) await drop(join(uploads, name));
    }
  }

  async function swap({ dir, found }: Pending, programs: boolean): Promise<void> {
    const { kind, staged } = found;
    const before = await readInstalled(home);
    const mine = (name: string) => before.some((e) => e.kind === kind && sameName(e.name, name));
    for (const { name } of staged) {
      const current = await entryOf(folder(kind, name));
      if (current && !(mine(name) && current.isDirectory())) throw new Error(`„${name}“ gibt es schon und wurde nicht hier hochgeladen. Es bleibt unverändert.`);
    }
    const others = before.filter((e) => !(e.kind === kind && staged.some((s) => sameName(s.name, e.name))));
    const listed = (allowed: boolean) => [...others, ...staged.map(({ name }) => ({ kind, name, programs: allowed }))];
    const moved: Array<{ target: string; from: string; backup?: string }> = [];
    try {
      // Erst ohne Programme eintragen: Bricht hier alles ab, läuft nichts, was nicht erlaubt ist
      await writeInstalled(home, listed(false));
      for (const [i, item] of staged.entries()) {
        const target = folder(kind, item.name);
        const step: (typeof moved)[number] = { target, from: item.dir };
        await mkdir(dirname(target), { recursive: true });
        if (await entryOf(target)) {
          const backup = join(dir, `alt-${i}`);
          await rename(target, backup);
          step.backup = backup;
        }
        moved.push(step);
        await rename(item.dir, target);
      }
      if (programs) await writeInstalled(home, listed(true));
    } catch (error) {
      try {
        for (const { target, from, backup } of moved.reverse()) {
          if (!(await entryOf(from))) await rename(target, from);
          if (backup) await rename(backup, target);
        }
        await writeInstalled(home, before);
      } catch {
        // Der alte Stand liegt dann noch im Upload und darf nicht verfallen
        await rename(dir, `${dir}.alt`).catch(() => undefined);
        throw new Error(`Die Installation ist gescheitert. Die vorige Fassung liegt in ${dir}.alt`);
      }
      const code = (error as NodeJS.ErrnoException).code;
      throw code ? new Error(`Die Installation ist gescheitert (${code}). Es bleibt beim alten Stand.`) : error;
    }
  }

  const quoted = (names: string[]) => names.map((name) => `„${name}“`).join(", ");

  return {
    home,
    list: () => readInstalled(home),
    inspect: (files) => inTurn(async () => {
      await sweep();
      const token = crypto.randomUUID();
      const dir = join(uploads, token);
      try {
        const found = await stage(dir, files);
        const installed = await readInstalled(home);
        state.pending.set(token, { dir, expires: now() + TTL_MS, found });
        const { staged: _, ...preview } = found;
        return { token, ...preview, replaces: found.names.some((name) => installed.some((e) => e.kind === found.kind && sameName(e.name, name))) };
      } catch (error) { await drop(dir); throw error; }
    }),
    install: (token, programs) => inTurn(async () => {
      const upload = state.pending.get(token);
      if (!upload) throw new Error(EXPIRED);
      state.pending.delete(token);
      try {
        if (now() > upload.expires) throw new Error(EXPIRED);
        // Nur ein echtes true zählt, und nur, wenn die Vorschau Programme gezeigt hat
        await locked(home, () => swap(upload, programs === true && upload.found.programs.length > 0));
        return `${quoted(upload.found.names)} ${upload.found.names.length === 1 ? "ist" : "sind"} installiert.`;
      } finally { await drop(upload.dir); }
    }),
    remove: (kind, name) => inTurn(() => locked(home, async () => {
      const list = await readInstalled(home);
      const entry = list.find((e) => e.kind === kind && e.name === name);
      if (!entry) throw new Error("Das wurde nicht hier hochgeladen und lässt sich nicht entfernen.");
      const target = folder(entry.kind, entry.name);
      const current = await entryOf(target);
      if (current && !current.isDirectory()) throw new Error(`${target} ist kein gewöhnlicher Ordner. Bitte selbst entfernen.`);
      const trash = join(uploads, crypto.randomUUID());
      if (current) {
        await mkdir(uploads, { recursive: true });
        await rename(target, trash).catch((error: NodeJS.ErrnoException) => { throw new Error(`Der Ordner lässt sich nicht entfernen (${error.code}). Läuft daraus noch ein Programm?`); });
      }
      try { await writeInstalled(home, list.filter((e) => e !== entry)); }
      catch (error) { if (current) await rename(trash, target); throw error; }
      await drop(trash);
      return `„${entry.name}“ ist entfernt.`;
    }))
  };
}
