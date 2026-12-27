import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CanvasCommand, CanvasMessage, Inspect } from "@/core/design/canvas";
import type { UiDesign } from "../state";

export type Mode = "bearbeiten" | "ansehen";
export interface Selection { id: string; label: string; inspect: Inspect }
/** Was aus dem Rahmen kommt; den Inhalt von op prüft erst der Hub */
export type FrameMessage = Exclude<CanvasMessage, { event: "op" }> | { type: "canvas"; event: "op"; op: unknown };
/** size: Maße eines Logos in seinen eigenen Einheiten */
export interface Page { html: string; mode: Mode; size?: { width: number; height: number } }

const MAX_LABEL = 60;
const MAX_VIEWS = 30;
const MAX_PARTS = 40;
const MAX_TEXT = 5000;
const MAX_NUMBER = 100_000;
/** Bleibt der neue Stand stumm, wird trotzdem gewechselt */
const SWAP_MS = 1000;

const ID = /^\d{1,9}$/;
const COLOR = /^#[0-9a-f]{6}$/;
const neighbour = (value: unknown): value is string | null => value === null || (typeof value === "string" && ID.test(value));

function readInspect(data: unknown): Inspect | undefined {
  if (typeof data !== "object" || data === null) return undefined;
  const { color, background, align, parts, before, after, sizable, picture, fixed, svg, fill, stroke, alt, ...rest } = data as Record<string, unknown>;
  const numbers = ["fontSize", "fontWeight", "radius", "paddingBlock", "paddingInline", "marginStart", "marginEnd", "width", "height", "left", "top"] as const;
  if (!numbers.every((name) => typeof rest[name] === "number" && Number.isFinite(rest[name]) && Math.abs(rest[name]) <= MAX_NUMBER)) return undefined;
  if (typeof color !== "string" || !COLOR.test(color) || !(background === null || (typeof background === "string" && COLOR.test(background)))) return undefined;
  const paint = (value: unknown): value is string | null => value === null || (typeof value === "string" && COLOR.test(value));
  if (!paint(fill) || !paint(stroke) || !(svg === null || svg === "logo" || svg === "gruppe" || svg === "form" || svg === "text")) return undefined;
  if (!(alt === null || (typeof alt === "string" && alt.length <= 500))) return undefined;
  if (align !== "left" && align !== "center" && align !== "right") return undefined;
  if (!Array.isArray(parts) || parts.length > MAX_PARTS || !parts.every((part): part is string => typeof part === "string" && part.length <= MAX_TEXT)) return undefined;
  if (!neighbour(before) || !neighbour(after) || typeof sizable !== "boolean" || typeof picture !== "boolean" || typeof fixed !== "boolean") return undefined;
  const sizes = Object.fromEntries(numbers.map((name) => [name, rest[name]])) as Pick<Inspect, (typeof numbers)[number]>;
  return { ...sizes, color, background, align, parts, before, after, sizable, picture, fixed, svg, fill, stroke, alt };
}

/** Der Rahmen zeigt fremden Code: Nur genau diese Formen zählen, alles andere bleibt ohne Wirkung. */
export function canvasMessage(data: unknown): FrameMessage | undefined {
  if (typeof data !== "object" || data === null) return undefined;
  const { type, event, id, label, top, views, inspect, op, direction } = data as Record<string, unknown>;
  if (type !== "canvas") return undefined;
  switch (event) {
    case "ready":
      if (!Array.isArray(views) || views.length > MAX_VIEWS || !views.every((v): v is string => typeof v === "string")) return undefined;
      return { type, event, views: views.map((v) => v.slice(0, MAX_LABEL)) };
    case "settled": case "released": return { type, event };
    case "scroll": return typeof top === "number" && Number.isFinite(top) ? { type, event, top: Math.max(0, Math.round(top)) } : undefined;
    case "op": return typeof op === "object" && op !== null ? { type, event, op } : undefined;
    case "step": return direction === "undo" || direction === "redo" ? { type, event, direction } : undefined;
    case "select": {
      if (typeof label !== "string") return undefined;
      if (id === null) return { type, event, id, label: "", inspect: null };
      const values = readInspect(inspect);
      return typeof id === "string" && ID.test(id) && values ? { type, event, id, label: label.slice(0, MAX_LABEL), inspect: values } : undefined;
    }
    default: return undefined;
  }
}

/** Passt die gewählte Breite nicht hin, wird verkleinert gezeigt statt umgebrochen. fixed: feste Höhe, die ganz zu sehen sein soll */
export function fitFrame(space: { width: number; height: number }, width: number, fixed?: number): { scale: number; height: number } {
  const across = space.width > 0 ? Math.min(1, space.width / width) : 1;
  if (fixed === undefined) return { scale: across, height: Math.round(space.height / across) };
  return { scale: space.height > 0 ? Math.min(across, space.height / fixed) : across, height: fixed };
}

interface Frame extends Page { key: number }

export function DesignPreview({ design, page, width, fixed, free = false, selected, onSelect, view = null, onViews, onOp, onStep, control }: {
  design: Pick<UiDesign, "title" | "running">; page: Page; width: number; /** feste Höhe einer Canvas */ fixed?: number; free?: boolean; selected: Selection | null; onSelect: (selection: Selection | null) => void;
  /** Ansicht einer App, die beim Bearbeiten zu sehen ist */
  view?: string | null; onViews?: (views: string[]) => void;
  onOp?: (op: unknown) => void; onStep?: (direction: "undo" | "redo") => void;
  /** Hierüber zeigt das Eigenschaftenfeld eine Änderung schon vor dem Schreiben */
  control?: React.RefObject<((command: CanvasCommand) => void) | null>;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const elements = useRef(new Map<number, HTMLIFrameElement>());
  const [space, setSpace] = useState({ width: 0, height: 0 });
  // Der neue Stand lädt verdeckt darunter, sonst flackert es nach jedem Handgriff
  const [frames, setFrames] = useState<Frame[]>([{ ...page, key: 0 }]);
  const count = useRef(0);
  const refocus = useRef(false);
  const { scale, height } = fitFrame(space, width, fixed);
  const last = useRef({ top: 0, selected, onSelect, view, onViews, onOp, onStep, scale, free, frames, running: design.running });
  last.current = { top: last.current.top, selected, onSelect, view, onViews, onOp, onStep, scale, free, frames, running: design.running };

  useEffect(() => {
    if (page.html === last.current.frames.at(-1)!.html) return;
    const key = count.current += 1;
    setFrames(([shown]) => (shown.html ? [shown, { ...page, key }] : [{ ...page, key }]));
  }, [page]);

  const swap = (key: number) => setFrames((old) => {
    if (old.length < 2 || old[1].key !== key) return old;
    refocus.current = document.activeElement === elements.current.get(old[0].key);
    return [old[1]];
  });
  /** Rahmen, deren Skript sich gemeldet hat; nur die können antworten */
  const alive = useRef(new Set<number>());
  /** Der neue Rahmen, der gerade ein zweites Mal wiederhergestellt wird und dann nach vorn kommt */
  const coming = useRef(-1);
  // Der alte Rahmen gibt erst ab, wenn dort niemand mehr tippt oder zieht
  const ask = (key: number) => {
    const [old, next] = last.current.frames;
    if (next?.key !== key || coming.current === key) return;
    if (old.mode === "bearbeiten" && alive.current.has(old.key)) elements.current.get(old.key)?.contentWindow?.postMessage({ type: "release" } satisfies CanvasCommand, "*");
    else swap(key);
  };
  const restore = (target: Window | null | undefined) => {
    const now = last.current;
    target?.postMessage({ type: "restore", id: now.selected?.id ?? null, top: now.top, view: now.view, scale: now.scale, free: now.free } satisfies CanvasCommand, "*");
  };
  const [shown, loading] = frames;
  useEffect(() => {
    if (!loading) return;
    const timer = setTimeout(() => ask(loading.key), SWAP_MS);
    return () => clearTimeout(timer);
  }, [loading]);
  useLayoutEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    // Sonst gingen die nächsten Tasten ins Leere
    const frame = elements.current.get(shown.key);
    frame?.focus();
    frame?.contentWindow?.focus();
  }, [shown.key]);

  useLayoutEffect(() => {
    const el = stage.current!;
    const measure = () => { if (el.clientWidth) setSpace({ width: el.clientWidth, height: el.clientHeight }); };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const listen = (event: MessageEvent) => {
      const now = last.current;
      const from = now.frames.find((frame) => { const target = elements.current.get(frame.key)?.contentWindow; return target && target === event.source; });
      // Beim Ansehen laufen die Skripte des Entwurfs; was sie schicken, zählt nie
      if (!from || from.mode !== "bearbeiten") return;
      const message = canvasMessage(event.data);
      if (!message) return;
      const visible = from === now.frames[0];
      if (message.event === "ready") {
        alive.current.add(from.key);
        now.onViews?.(message.views);
        restore(event.source as Window);
      } else if (message.event === "settled") { if (coming.current === from.key) swap(from.key); else ask(from.key); }
      else if (message.event === "released") {
        const next = now.frames[1];
        if (!visible || !next) return;
        if (next.mode === "ansehen" || !alive.current.has(next.key)) { swap(next.key); return; }
        // Auswahl und Stelle können sich seit dem Laden geändert haben
        coming.current = next.key;
        restore(elements.current.get(next.key)?.contentWindow);
      }
      else if (message.event === "select" && !visible && coming.current !== from.key) return;
      else if (message.event === "select") now.onSelect(message.id === null || !message.inspect ? null : { id: message.id, label: message.label, inspect: message.inspect });
      else if (!visible) return;
      else if (message.event === "scroll") now.top = message.top;
      else if (now.running) return;
      else if (message.event === "op") now.onOp?.(message.op);
      else now.onStep?.(message.direction);
    };
    addEventListener("message", listen);
    return () => removeEventListener("message", listen);
  }, []);

  const tell = (command: CanvasCommand) => { const [frame] = last.current.frames; if (frame.mode === "bearbeiten") elements.current.get(frame.key)?.contentWindow?.postMessage(command, "*"); };
  useEffect(() => { if (control) control.current = tell; return () => { if (control) control.current = null; }; }, [control]);
  // Wird die Auswahl hier aufgehoben, soll auch der Rand im Entwurf verschwinden
  const chosen = selected?.id ?? null;
  useEffect(() => tell({ type: "select", id: chosen }), [chosen]);
  useEffect(() => { if (view !== null) tell({ type: "view", view }); }, [view]);
  useEffect(() => tell({ type: "scale", scale }), [scale]);

  return (
    <div className="stage" ref={stage}>
      {frames.map((frame) => (
        <iframe
          key={frame.key} ref={(el) => { if (el) elements.current.set(frame.key, el); else elements.current.delete(frame.key); }}
          title={frame === shown ? `Vorschau: ${design.title}` : "Vorschau lädt"} aria-hidden={frame !== shown || undefined} sandbox="allow-scripts" srcDoc={frame.html} inert={design.running || frame !== shown}
          onLoad={() => { if (frame.mode === "ansehen") ask(frame.key); }}
          style={{ width, height, scale: scale < 1 ? String(scale) : undefined, left: Math.max(0, (space.width - width * scale) / 2), top: fixed === undefined ? 0 : Math.max(0, (space.height - height * scale) / 2), zIndex: frame === shown ? 1 : 0 }}
        />
      ))}
    </div>
  );
}
