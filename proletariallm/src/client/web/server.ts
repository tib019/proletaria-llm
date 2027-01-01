import page from "./ui/index.html";
import type { PlanOverview, PlanSummary } from "@/core/plan/overview";
import type { ExportFormat } from "@/core/design";
import type { StoredImage } from "@/core/images";
import { MAX_FILE_BYTES } from "./attachments";
import { AntiKiError, isAntiKiView, type AntiKiView } from "./anti-ki";
import type { DesignDesk } from "./design";
import type { FirmaDesk } from "./firma";
import type { FirmaMessage } from "./firma-state";
import type { ClientMessage, ExtensionPreview, InstalledExtension, IssueList, ProjectSummary, SessionSummary, UiEvent, UiInfo, UiState } from "./state";

export interface UploadedFile { path: string; bytes: Uint8Array }
export interface ExtensionBackend {
  /** prüft einen Upload und hält ihn bereit; installiert nichts */
  inspect(files: UploadedFile[]): Promise<ExtensionPreview>;
  /** programs: Hooks und MCP-Server dürfen starten. Ergebnis: Hinweis für den Nutzer */
  install(token: string, programs: boolean): Promise<string>;
  remove(kind: InstalledExtension["kind"], name: string): Promise<string>;
}

export interface UiBackend {
  attach(name: string, bytes: Uint8Array): Promise<string>;
  pickFolder(): Promise<string | undefined>;
  issues(): Promise<IssueList>;
  readonly extensions: ExtensionBackend;
  snapshot(): UiState;
  subscribe(listener: (event: UiEvent) => void): () => void;
  handle(message: ClientMessage): Promise<void>;
  sessions(): Promise<SessionSummary[]>;
  projects(): Promise<ProjectSummary[]>;
  info(): UiInfo | Promise<UiInfo>;
  image(id: string): Promise<StoredImage | undefined>;
  plans(): Promise<PlanSummary[]>;
  plan(file: string): Promise<PlanOverview>;
  antiKi(view: AntiKiView, params: URLSearchParams): Promise<unknown>;
  readonly design: Pick<DesignDesk, "list" | "preview" | "export" | "style">;
  /** nur im Programm */
  readonly firma?: Pick<FirmaDesk, "snapshot" | "subscribe" | "handle" | "diff" | "plans" | "planOverview">;
}

const MIN_WIDTH = 320;
const MAX_WIDTH = 1920;

/** Ein Entwurf ist fremder Code: Er geht nur als Text in JSON oder als Download hinaus, nie als Seite dieser Adresse. */
async function serveDesign(design: UiBackend["design"], path: string, params: URLSearchParams): Promise<Response | undefined> {
  const name = params.get("name") ?? "";
  try {
    if (path === "/api/designs") return Response.json(await design.list());
    if (path === "/api/design/style") return Response.json({ style: (await design.style(params.get("from") ?? undefined)) ?? null });
    if (path === "/api/design/preview") {
      const version = params.get("version");
      return Response.json(await design.preview(name, params.get("mode") === "ansehen" ? "ansehen" : "bearbeiten", version ? Number(version) : undefined), { headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } });
    }
    if (path === "/api/design/export") {
      const width = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(Number(params.get("width"))) || 1280));
      const { bytes, type, file } = await design.export(name, (params.get("format") ?? "html") as ExportFormat, width);
      return new Response(bytes as string | Uint8Array<ArrayBuffer>, { headers: { "content-type": type, "content-disposition": `attachment; filename="${file}"`, "x-content-type-options": "nosniff", "cache-control": "no-store" } });
    }
  } catch (error) { return new Response(error instanceof Error ? error.message : String(error), { status: 404 }); }
  return undefined;
}

/** Obergrenze eines Uploads samt Beiwerk; was entpackt zu groß ist, lehnt erst der Store ab */
const MAX_UPLOAD_BYTES = 60 * 1024 * 1024;

const tooLarge = (request: Request, max: number) => Number(request.headers.get("content-length")) > max;
const rejected = (message: string, status = 400) => new Response(message, { status });

/** Alles, was auf dem Rechner etwas ablegt, installiert oder ein Fenster öffnet. */
async function servePost(backend: UiBackend, url: URL, request: Request, wait: (seconds: number) => void): Promise<Response | undefined> {
  try {
    if (url.pathname === "/api/attach") {
      const limit = () => rejected("Die Datei ist zu groß, höchstens 25 MB.", 413);
      if (tooLarge(request, MAX_FILE_BYTES)) return limit();
      const bytes = new Uint8Array(await request.arrayBuffer());
      // Ohne content-length zeigt sich die Größe erst jetzt
      if (bytes.length > MAX_FILE_BYTES) return limit();
      return Response.json({ path: await backend.attach(url.searchParams.get("name") ?? "", bytes) });
    }
    if (url.pathname === "/api/pick-folder") {
      // Das Auswahlfenster bleibt offen, bis der Nutzer entschieden hat
      wait(0);
      return Response.json({ path: (await backend.pickFolder()) ?? null });
    }
    if (url.pathname === "/api/extensions/inspect") {
      const limit = () => rejected("Der Upload ist zu groß, höchstens 60 MB.", 413);
      if (tooLarge(request, MAX_UPLOAD_BYTES)) return limit();
      wait(120);
      const form = await request.formData();
      const files = form.getAll("file");
      const paths = form.getAll("path");
      if (!files.length || files.length !== paths.length || !files.every((file) => file instanceof Blob) || !paths.every((path) => typeof path === "string")) return rejected("Der Upload ist unvollständig.");
      if (files.reduce((sum, file) => sum + (file as Blob).size, 0) > MAX_UPLOAD_BYTES) return limit();
      return Response.json(await backend.extensions.inspect(await Promise.all(files.map(async (file, i) => ({ path: paths[i] as string, bytes: new Uint8Array(await (file as Blob).arrayBuffer()) })))));
    }
    if (url.pathname === "/api/extensions/install") {
      wait(120);
      const { token, programs } = (await request.json()) as { token?: unknown; programs?: unknown };
      if (typeof token !== "string") return rejected("Kennung des Uploads fehlt.");
      // Programme starten nur bei einem echten Ja, nicht bei "false" oder 1
      return Response.json({ message: await backend.extensions.install(token, programs === true) });
    }
    if (url.pathname === "/api/extensions/remove") {
      wait(120);
      const { kind, name } = (await request.json()) as { kind?: unknown; name?: unknown };
      if ((kind !== "plugin" && kind !== "skill") || typeof name !== "string") return rejected("Unbekannte Erweiterung.");
      return Response.json({ message: await backend.extensions.remove(kind, name) });
    }
  } catch (error) { return rejected(error instanceof Error ? error.message : String(error)); }
  return undefined;
}

interface SocketData { unsubscribe?: () => void }
const isFirma = (message: ClientMessage | FirmaMessage): message is FirmaMessage => message.type.startsWith("firma_");

/** Wer hier hereinkommt, kann Befehle auf dem Rechner ausführen lassen: nur dieser Rechner, nur mit Schlüssel, nie von fremden Seiten aus. */
export function startUiServer(backend: UiBackend, options: { port?: number; key?: string; onWindows?: (count: number) => void } = {}) {
  let windows = 0;
  const key = options.key ?? crypto.randomUUID();
  const server = Bun.serve<SocketData, string>({
    port: options.port ?? 4747,
    hostname: "127.0.0.1",
    development: false,
    routes: { "/": page },
    async fetch(request, self) {
      const url = new URL(request.url);
      // Für das Bild startet erst ein Browser; nach 10 s Stille trennte der Server sonst die Verbindung
      if (url.pathname === "/api/design/export" || url.pathname === "/api/design/style") self.timeout(request, 90);
      const host = request.headers.get("host") ?? "";
      const cookieName = `plm_${self.port}`;
      if (host !== `127.0.0.1:${self.port}` && host !== `localhost:${self.port}`) return new Response("Falscher Host", { status: 403 });
      if (url.pathname === "/auth") {
        if (url.searchParams.get("key") !== key) return new Response("Schlüssel ungültig. Oberfläche neu mit proletaria --ui öffnen.", { status: 401 });
        return new Response(null, { status: 303, headers: { location: "/", "set-cookie": `${cookieName}=${key}; HttpOnly; SameSite=Strict; Path=/` } });
      }
      const cookies = (request.headers.get("cookie") ?? "").split(/;\s*/);
      if (!cookies.includes(`${cookieName}=${key}`)) return new Response("Nicht angemeldet", { status: 401 });
      const origin = request.headers.get("origin");
      if (origin ? origin !== `http://${host}` : url.pathname === "/ws") return new Response("Fremde Herkunft", { status: 403 });
      if (url.pathname === "/ws") return self.upgrade(request, { data: {} }) ? undefined : new Response("WebSocket erwartet", { status: 400 });
      if (request.method === "POST") {
        // Browser nennen bei POST immer die Herkunft; fehlt sie, kommt die Anfrage nicht aus unserem Fenster
        if (!origin) return new Response("Fremde Herkunft", { status: 403 });
        return (await servePost(backend, url, request, (seconds) => self.timeout(request, seconds))) ?? new Response("Nicht gefunden", { status: 404 });
      }
      if (request.method === "GET" && url.pathname === "/api/issues") {
        self.timeout(request, 60);
        try { return Response.json(await backend.issues()); }
        catch (error) { return rejected(error instanceof Error ? error.message : String(error)); }
      }
      if (request.method === "GET" && url.pathname === "/api/sessions") return Response.json(await backend.sessions());
      if (request.method === "GET" && url.pathname === "/api/projects") return Response.json(await backend.projects());
      if (request.method === "GET" && url.pathname === "/api/info") return Response.json(await backend.info());
      if (request.method === "GET" && url.pathname === "/api/image") {
        const image = await backend.image(url.searchParams.get("id") ?? "");
        // Der Name ist die Prüfsumme des Inhalts, das Bild ändert sich also nie
        if (image) return new Response(image.bytes as Uint8Array<ArrayBuffer>, { headers: { "content-type": image.type, "x-content-type-options": "nosniff", "cache-control": "private, max-age=31536000, immutable" } });
        return new Response("Bild nicht gefunden", { status: 404 });
      }
      if (request.method === "GET" && url.pathname === "/api/plans") return Response.json(await backend.plans());
      if (request.method === "GET" && url.pathname === "/api/plan") {
        try { return Response.json(await backend.plan(url.searchParams.get("file") ?? "")); }
        catch (error) { return new Response(error instanceof Error ? error.message : String(error), { status: 404 }); }
      }
      if (request.method === "GET" && url.pathname === "/api/firma/diff" && backend.firma) {
        try { return Response.json({ diff: await backend.firma.diff(url.searchParams.get("id") ?? "") }); }
        catch (error) { return rejected(error instanceof Error ? error.message : String(error), 404); }
      }
      if (request.method === "GET" && (url.pathname === "/api/firma/plans" || url.pathname === "/api/firma/plan") && backend.firma) {
        const projekt = url.searchParams.get("projekt") ?? "";
        try { return Response.json(url.pathname === "/api/firma/plans" ? await backend.firma.plans(projekt) : await backend.firma.planOverview(projekt, url.searchParams.get("datei") ?? "")); }
        catch (error) { return rejected(error instanceof Error ? error.message : String(error), 404); }
      }
      const design = request.method === "GET" && url.pathname.startsWith("/api/design") && await serveDesign(backend.design, url.pathname, url.searchParams);
      if (design) return design;
      const view = /^\/api\/anti-ki\/([a-z]+)$/.exec(url.pathname)?.[1];
      if (request.method === "GET" && view && isAntiKiView(view)) {
        try { return Response.json(await backend.antiKi(view, url.searchParams)); }
        catch (error) {
          const reason = error instanceof AntiKiError ? error.reason : "other";
          return Response.json({ reason, message: error instanceof Error ? error.message : String(error) }, { status: 503 });
        }
      }
      return new Response("Nicht gefunden", { status: 404 });
    },
    websocket: {
      idleTimeout: 0,
      open(socket) {
        options.onWindows?.(windows += 1);
        socket.send(JSON.stringify({ type: "reset", state: backend.snapshot() }));
        const send = (event: unknown) => { socket.send(JSON.stringify(event)); };
        const leave = [backend.subscribe(send)];
        if (backend.firma) { send({ type: "firma", state: backend.firma.snapshot() }); leave.push(backend.firma.subscribe(send)); }
        socket.data.unsubscribe = () => { for (const end of leave) end(); };
      },
      async message(socket, raw) {
        let message: ClientMessage | FirmaMessage | undefined;
        try {
          message = JSON.parse(String(raw)) as ClientMessage | FirmaMessage;
          if (!isFirma(message)) await backend.handle(message);
          else if (backend.firma) await backend.firma.handle(message);
          else throw new Error("Die Firma ist hier nicht offen.");
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          if (message && isFirma(message)) { socket.send(JSON.stringify({ type: "firma_refused", message: reason, request: message })); return; }
          if (message?.type.startsWith("design_")) {
            socket.send(JSON.stringify({ type: "design_refused", message: reason, ...(message.type === "design_send" ? { text: message.text, images: message.images } : {}) }));
            return;
          }
          socket.send(JSON.stringify({ type: "notice", level: "error", text: reason }));
          if (message?.type === "send") socket.send(JSON.stringify({ type: "returned", text: message.text, images: message.images }));
        }
      },
      close(socket) { socket.data.unsubscribe?.(); options.onWindows?.(windows -= 1); }
    }
  });
  return { url: `http://127.0.0.1:${server.port}/auth?key=${key}`, port: server.port!, key, stop: () => server.stop(true) };
}
