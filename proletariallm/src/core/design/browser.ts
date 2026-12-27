import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findBrowser } from "@/runtime/documents/render";

const START_MS = 15_000;
const CALL_MS = 20_000;

type Params = Record<string, unknown>;
export interface BrowserPage {
  send<T = Params>(method: string, params?: Params): Promise<T>;
  on(method: string, listener: (params: Params) => void): void;
  goto(url: string): Promise<void>;
  evaluate<T>(expression: string): Promise<T>;
  click(x: number, y: number): Promise<void>;
  /** held: etwa "ctrl+shift" */
  key(key: string, held?: string): Promise<void>;
  type(text: string): Promise<void>;
  /** release: false lässt die Taste gedrückt */
  drag(from: [number, number], to: [number, number], options?: { release?: boolean; held?: string }): Promise<void>;
  close(): Promise<void>;
}

const modifiers = (held: string) => held.split("+").reduce((sum, name) => sum + (({ alt: 1, ctrl: 2, meta: 4, shift: 8 } as Record<string, number>)[name] ?? 0), 0);

/** Kein Weg hinaus, auch nicht für Vorabladen, Verbindungen auf Vorrat und WebRTC, die das Abfangen der Anfragen nicht sieht */
const OFFLINE = ["--proxy-server=127.0.0.1:9", "--proxy-bypass-list=<-loopback>", "--host-resolver-rules=MAP * ~NOTFOUND", "--webrtc-ip-handling-policy=disable_non_proxied_udp"];

/** Eine Seite in einem frischen, unsichtbaren Chrome oder Edge, gesteuert über das DevTools-Protokoll. */
export async function openPage(width: number, height: number, { offline = false, signal }: { offline?: boolean; /** beendet den Browser sofort, auch wenn er hängt */ signal?: AbortSignal } = {}): Promise<BrowserPage> {
  const browser = findBrowser();
  signal?.throwIfAborted();
  if (!browser) throw new Error("Kein Chrome, Edge oder Chromium gefunden. Pfad in PROLETARIA_BROWSER setzen.");
  const dir = await mkdtemp(join(tmpdir(), "plm-design-"));
  const child = spawn(browser, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-background-networking", "--hide-scrollbars", "--remote-debugging-port=0", ...(offline ? OFFLINE : []), `--user-data-dir=${dir}`, "about:blank"], { stdio: "ignore", windowsHide: true });
  let gone: Error | undefined;
  child.on("error", (error) => { gone = error; });
  const exited = new Promise<void>((done) => { child.once("close", () => { gone ??= new Error("Der Browser hat sich beendet."); done(); }); child.once("error", () => done()); });
  let socket: WebSocket | undefined;
  const calls = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
  const abort = () => {
    gone ??= new Error("Abgebrochen.");
    for (const call of calls.values()) call.reject(gone);
    calls.clear();
    child.kill();
  };
  signal?.addEventListener("abort", abort, { once: true });
  const cleanUp = async () => {
    signal?.removeEventListener("abort", abort);
    socket?.close();
    child.kill();
    await Promise.race([exited, Bun.sleep(3000)]);
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => { /* Profil noch gesperrt */ });
  };
  try {
    let port = "";
    for (const until = Date.now() + START_MS; !port; ) {
      if (gone) throw gone;
      if (Date.now() > until) throw new Error("Der Browser startet nicht.");
      port = (await readFile(join(dir, "DevToolsActivePort"), "utf8").catch(() => "")).split("\n")[0];
      if (!port) await Bun.sleep(40);
    }
    const targets = (await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal })).json()) as Array<{ type: string; webSocketDebuggerUrl: string }>;
    const target = targets.find((t) => t.type === "page");
    if (!target) throw new Error("Der Browser zeigt keine Seite.");
    const ws = socket = new WebSocket(target.webSocketDebuggerUrl);
    const listeners = new Map<string, Array<(params: Params) => void>>();
    ws.onmessage = ({ data }) => {
      const message = JSON.parse(String(data)) as { id?: number; result?: unknown; error?: { message: string }; method?: string; params?: Params };
      if (message.id !== undefined) {
        const call = calls.get(message.id);
        calls.delete(message.id);
        if (message.error) call?.reject(new Error(message.error.message)); else call?.resolve(message.result);
      } else for (const listener of listeners.get(message.method ?? "") ?? []) listener(message.params ?? {});
    };
    ws.onclose = () => { for (const call of calls.values()) call.reject(new Error("Verbindung zum Browser verloren.")); calls.clear(); };
    await new Promise<void>((done, failed) => { ws.onopen = () => done(); ws.onerror = () => failed(new Error("Keine Verbindung zum Browser.")); });
    let last = 0;
    const page: BrowserPage = {
      send: <T>(method: string, params: Params = {}) => new Promise<T>((resolve, reject) => {
        if (gone) { reject(gone); return; }
        const id = (last += 1);
        const timer = setTimeout(() => { calls.delete(id); reject(new Error(`Der Browser antwortet nicht (${method}).`)); }, CALL_MS);
        calls.set(id, { resolve: (value) => { clearTimeout(timer); resolve(value as T); }, reject: (error) => { clearTimeout(timer); reject(error); } });
        ws.send(JSON.stringify({ id, method, params }));
      }),
      on(method, listener) { listeners.set(method, [...(listeners.get(method) ?? []), listener]); },
      async goto(url) {
        const loaded = new Promise<void>((done) => page.on("Page.loadEventFired", () => done()));
        await page.send("Page.navigate", { url });
        await Promise.race([loaded, exited, Bun.sleep(CALL_MS)]);
        if (gone) throw gone;
      },
      async evaluate<T>(expression: string) {
        return (await page.send<{ result: { value: T } }>("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result.value;
      },
      async click(x, y) {
        for (const type of ["mousePressed", "mouseReleased"]) await page.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
      },
      async key(key, held = "") {
        const code = /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : key;
        for (const type of ["rawKeyDown", "keyUp"]) await page.send("Input.dispatchKeyEvent", { type, key, code, modifiers: modifiers(held), windowsVirtualKeyCode: /^[a-z]$/i.test(key) ? key.toUpperCase().charCodeAt(0) : 0 });
      },
      async type(text) {
        for (const char of text) {
          await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: char, text: char });
          await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: char });
        }
      },
      async drag(from, to, { release = true, held = "" } = {}) {
        const mouse = (type: string, [x, y]: [number, number], buttons: number) => page.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons, clickCount: 1, modifiers: modifiers(held) });
        await mouse("mousePressed", from, 1);
        for (let i = 1; i <= 4; i += 1) await mouse("mouseMoved", [from[0] + ((to[0] - from[0]) * i) / 4, from[1] + ((to[1] - from[1]) * i) / 4], 1);
        if (release) await mouse("mouseReleased", to, 0);
      },
      close: cleanUp
    };
    await page.send("Page.enable");
    await page.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
    return page;
  } catch (error) { await cleanUp(); throw error; }
}
