import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CanvasCommand, CanvasMessage } from "@/core/design/canvas";
import type { UiDesign } from "../state";

export type Mode = "bearbeiten" | "ansehen";
export interface Selection { id: string; label: string }

const MAX_LABEL = 60;
const MAX_VIEWS = 30;

/** Der Rahmen zeigt fremden Code: Nur genau diese Formen zählen, alles andere bleibt ohne Wirkung. */
export function canvasMessage(data: unknown): CanvasMessage | undefined {
  if (typeof data !== "object" || data === null) return undefined;
  const { type, event, id, label, top, views } = data as Record<string, unknown>;
  if (type !== "canvas") return undefined;
  if (event === "ready") {
    if (!Array.isArray(views) || views.length > MAX_VIEWS || !views.every((v): v is string => typeof v === "string")) return undefined;
    return { type, event, views: views.map((v) => v.slice(0, MAX_LABEL)) };
  }
  if (event === "scroll") return typeof top === "number" && Number.isFinite(top) ? { type, event, top: Math.max(0, Math.round(top)) } : undefined;
  if (event !== "select" || typeof label !== "string") return undefined;
  if (id !== null && !(typeof id === "string" && /^\d{1,9}$/.test(id))) return undefined;
  return { type, event, id, label: label.slice(0, MAX_LABEL) };
}

/** Passt die gewählte Breite nicht hin, wird verkleinert gezeigt statt umgebrochen. */
export function fitFrame(space: { width: number; height: number }, width: number): { scale: number; height: number } {
  const scale = space.width > 0 ? Math.min(1, space.width / width) : 1;
  return { scale, height: Math.round(space.height / scale) };
}

export function DesignPreview({ design, html, mode, width, selected, onSelect, view = null, onViews }: {
  design: Pick<UiDesign, "title" | "running">; html: string; mode: Mode; width: number; selected: Selection | null; onSelect: (selection: Selection | null) => void;
  /** Ansicht einer App, die beim Bearbeiten zu sehen ist */
  view?: string | null; onViews?: (views: string[]) => void;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [space, setSpace] = useState({ width: 0, height: 0 });
  const last = useRef({ top: 0, selected, onSelect, view, onViews });
  last.current = { top: last.current.top, selected, onSelect, view, onViews };

  useLayoutEffect(() => {
    const el = stage.current!;
    const measure = () => { if (el.clientWidth) setSpace({ width: el.clientWidth, height: el.clientHeight }); };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (mode !== "bearbeiten") return;
    const listen = (event: MessageEvent) => {
      const target = frame.current?.contentWindow;
      if (!target || event.source !== target) return;
      const message = canvasMessage(event.data);
      if (message?.event === "select") last.current.onSelect(message.id === null ? null : { id: message.id, label: message.label });
      else if (message?.event === "scroll") last.current.top = message.top;
      else if (message) {
        last.current.onViews?.(message.views);
        target.postMessage({ type: "restore", id: last.current.selected?.id ?? null, top: last.current.top, view: last.current.view } satisfies CanvasCommand, "*");
      }
    };
    addEventListener("message", listen);
    return () => removeEventListener("message", listen);
  }, [mode]);

  // Wird die Auswahl hier aufgehoben, soll auch der Rand im Entwurf verschwinden
  const chosen = selected?.id ?? null;
  useEffect(() => { if (mode === "bearbeiten") frame.current?.contentWindow?.postMessage({ type: "select", id: chosen } satisfies CanvasCommand, "*"); }, [chosen, mode]);
  useEffect(() => { if (mode === "bearbeiten" && view !== null) frame.current?.contentWindow?.postMessage({ type: "view", view } satisfies CanvasCommand, "*"); }, [view, mode]);

  const { scale, height } = fitFrame(space, width);
  return (
    <div className="stage" ref={stage}>
      <iframe
        ref={frame} title={`Vorschau: ${design.title}`} sandbox="allow-scripts" srcDoc={html} inert={design.running}
        style={{ width, height, scale: scale < 1 ? String(scale) : undefined, marginLeft: Math.max(0, (space.width - width * scale) / 2) }}
      />
    </div>
  );
}
