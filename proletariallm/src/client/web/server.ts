import page from "./ui/index.html";
import type { PlanOverview, PlanSummary } from "@/core/plan/overview";
import type { ExportFormat } from "@/core/design";
import type { StoredImage } from "@/core/images";
import { AntiKiError, isAntiKiView, type AntiKiView } from "./anti-ki";
import type { DesignDesk } from "./design";
import type { ClientMessage, SessionSummary, UiEvent, UiInfo, UiState } from "./state";

export interface UiBackend {
  snapshot(): UiState;
  subscribe(listener: (event: UiEvent) => void): () => void;
  handle(message: ClientMessage): Promise<void>;
  sessions(): Promise<SessionSummary[]>;
  info(): UiInfo | Promise<UiInfo>;
  image(id: string): Promise<StoredImage | undefined>;
  plans(): Promise<PlanSummary[]>;
  plan(file: string): Promise<PlanOverview>;
  antiKi(view: AntiKiView, params: URLSearchParams): Promise<unknown>;
  readonly design: Pick<DesignDesk, "list" | "preview" | "export" | "style">;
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

interface SocketData { unsubscribe?: () => void }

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
      if (request.method === "GET" && url.pathname === "/api/sessions") return Response.json(await backend.sessions());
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
        socket.data.unsubscribe = backend.subscribe((event) => socket.send(JSON.stringify(event)));
      },
      async message(socket, raw) {
        let message: ClientMessage | undefined;
        try { message = JSON.parse(String(raw)) as ClientMessage; await backend.handle(message); }
        catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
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
