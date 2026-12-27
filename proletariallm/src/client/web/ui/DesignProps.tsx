import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { Inspect } from "@/core/design/canvas";
import type { CanvasOp, StyleName, StyleSet } from "@/core/design/ops";

const WEIGHTS = [[400, "Normal"], [500, "Kräftig"], [600, "Halbfett"], [700, "Fett"], [800, "Extrafett"]] as const;
const ALIGNS = [["left", "Links"], ["center", "Mitte"], ["right", "Rechts"]] as const;

/** Steigt mit jeder Ablehnung: Dann zeigen die Felder wieder, was wirklich gilt */
const Refused = createContext(0);
/** Farben des eigenen Stils, zum schnellen Übernehmen */
const Swatches = createContext<string[]>([]);

/** Solange jemand tippt, überschreibt ein neuer Stand das Feld nicht. */
function useDraft(value: string): { text: string; setText: (text: string) => void; busy: React.RefObject<boolean> } {
  const [text, setText] = useState(value);
  const busy = useRef(false);
  const refused = useContext(Refused);
  useEffect(() => { if (!busy.current) setText(value); }, [value, refused]);
  return { text, setText, busy };
}

/** Gilt mit Enter oder beim Verlassen, Esc verwirft */
function TextField({ label, value, max = 5000, empty = false, onCommit }: { label: string; value: string; max?: number; /** leer ist auch eine Angabe */ empty?: boolean; onCommit: (text: string) => void }) {
  const { text, setText, busy } = useDraft(value);
  const skip = useRef(false);
  return (
    <label className="prop wide">{label}
      <textarea
        rows={Math.min(4, Math.ceil(value.length / 28) || 1)} maxLength={max} readOnly={value.length >= max} value={text}
        onFocus={() => { busy.current = true; }}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || (e.key !== "Enter" && e.key !== "Escape")) return;
          e.preventDefault();
          skip.current = e.key === "Escape";
          e.currentTarget.blur();
        }}
        onBlur={() => {
          busy.current = false;
          const next = text.replace(/[ \t\r\n\f]+/g, " ").trim();
          if (skip.current || (!next && !empty) || next === value) setText(value);
          else onCommit(next);
          skip.current = false;
        }}
      />
    </label>
  );
}

function NumberField({ label, value, min = 0, max = 4000, onTry, onCommit }: { label: string; value: number; min?: number; max?: number; /** null: zurücknehmen */ onTry: (value: number | null) => void; onCommit: (value: number) => void }) {
  const { text, setText, busy } = useDraft(String(value));
  const tried = useRef(false);
  const back = () => { setText(String(value)); if (tried.current) onTry(null); tried.current = false; };
  const read = (raw: string) => { const n = Number(raw); return raw.trim() !== "" && Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : undefined; };
  const apply = () => {
    const next = read(text);
    if (next === undefined || next === value) back();
    else { tried.current = false; setText(String(next)); onCommit(next); }
  };
  return (
    <label className="prop">{label}
      <input
        type="number" min={min} max={max} value={text}
        onFocus={() => { busy.current = true; }}
        onChange={(e) => { busy.current = true; setText(e.target.value); const next = read(e.target.value); if (next !== undefined && String(next) === e.target.value) { tried.current = true; onTry(next); } }}
        onKeyDown={(e) => { if (e.key === "Enter") { busy.current = false; apply(); } if (e.key === "Escape") back(); }}
        onBlur={() => { busy.current = false; apply(); }}
      />
    </label>
  );
}

/** Der Farbwähler meldet jede Bewegung; geschrieben wird erst, wenn er zugeht. */
function ColorField({ label, value, onTry, onCommit, children }: { label: string; value: string | null; onTry: (value: string) => void; onCommit: (value: string) => void; children?: ReactNode }) {
  const input = useRef<HTMLInputElement>(null);
  const commit = useRef(onCommit);
  commit.current = onCommit;
  useEffect(() => {
    const el = input.current!;
    const change = () => commit.current(el.value);
    el.addEventListener("change", change);
    return () => el.removeEventListener("change", change);
  }, []);
  const swatches = useContext(Swatches);
  const refused = useContext(Refused);
  useEffect(() => { input.current!.value = value ?? "#ffffff"; }, [value, refused]);
  return (
    <div className="prop"><label>{label}<input ref={input} type="color" defaultValue={value ?? "#ffffff"} data-none={value === null || undefined} onInput={(e) => onTry(e.currentTarget.value)} /></label>
      {swatches.length > 0 && <div className="swatches">{swatches.map((color, i) => <button key={i} type="button" aria-label={`${label}: Stilfarbe ${color}`} title={color} style={{ background: color }} onClick={() => onCommit(color)} />)}</div>}
      {children}</div>
  );
}

export function DesignProps({ id, label, inspect, free, disabled, refused = 0, swatches = [], onOp, onTry }: {
  swatches?: string[];
  id: string; label: string; inspect: Inspect; free: boolean; disabled: boolean; refused?: number; onOp: (op: CanvasOp) => void; onTry: (set: Record<string, string>) => void;
}) {
  const set = (change: StyleSet) => onOp({ op: "style", id, set: change });
  const number = (text: string, name: StyleName, value: number, min?: number, max?: number) => (
    <NumberField label={text} value={value} min={min} max={max} onTry={(v) => onTry(v === null ? {} : { [name]: `${v}px` })} onCommit={(v) => set({ [name]: v })} />
  );
  const colors = <div className="prop-group">
    {!inspect.fixed && <ColorField label="Schrift" value={inspect.color} onTry={(v) => onTry({ color: v })} onCommit={(v) => set({ color: v })} />}
    <ColorField label="Hintergrund" value={inspect.background} onTry={(v) => onTry({ background: v })} onCommit={(v) => set({ background: v })}>
      {inspect.background !== null && <button type="button" className="quiet" onClick={() => set({ background: "transparent" })}>ohne</button>}
    </ColorField>
  </div>;
  const { svg } = inspect;
  const paint = (text: string, name: "fill" | "stroke") => (
    <ColorField label={text} value={inspect[name]} onTry={(v) => onTry({ [name]: v })} onCommit={(v) => set({ [name]: v })}>
      {inspect[name] !== null && <button type="button" className="quiet" onClick={() => set({ [name]: "none" })}>ohne</button>}
    </ColorField>
  );
  const weight = (
    <label className="prop">Stärke
      <select value={inspect.fontWeight} onChange={(e) => set({ "font-weight": Number(e.target.value) })}>
        {!WEIGHTS.some(([value]) => value === inspect.fontWeight) && <option value={inspect.fontWeight} disabled>{inspect.fontWeight}</option>}
        {WEIGHTS.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
      </select>
    </label>
  );
  const [back, front] = free || svg ? ["Nach hinten", "Nach vorn"] : ["Eins vor", "Eins zurück"];
  return (
    <Refused value={refused}><Swatches value={swatches}><fieldset className="props" disabled={disabled}>
      <legend>{label}</legend>
      {inspect.parts.map((text, part) => <TextField key={part} label={inspect.parts.length > 1 ? `Text ${part + 1}` : "Text"} value={text} onCommit={(next) => onOp({ op: "text", id, part, was: text, text: next })} />)}
      {inspect.alt !== null && <TextField label="Bildbeschreibung" value={inspect.alt} max={500} empty onCommit={(text) => onOp({ op: "alt", id, text })} />}
      {svg === "logo" ? <p className="hint">Klick ein Teil an, um es zu ändern.</p> : svg === "gruppe" ? <p className="hint">Mehrere Teile zusammen. Doppelklick wählt eines daraus.</p> : svg ? <div className="prop-group">{paint("Füllung", "fill")}{paint("Linie", "stroke")}</div> : inspect.alt === null && colors}
      {svg === "text" && <div className="prop-group">{number("Schriftgröße", "font-size", inspect.fontSize, 8, 400)}{weight}</div>}
      {!inspect.fixed && <>
        {!svg && <>
        {inspect.alt === null && <>
        <div className="prop-group">
          {number("Schriftgröße", "font-size", inspect.fontSize, 8, 400)}
          {weight}
        </div>
        <div className="segments" role="group" aria-label="Ausrichtung">
          {ALIGNS.map(([value, name]) => <button key={value} type="button" aria-pressed={inspect.align === value} onClick={() => set({ "text-align": value })}>{name}</button>)}
        </div>
        </>}
        <div className="prop-group">
          {free && <>{number("Von links", "left", inspect.left, -4000)}{number("Von oben", "top", inspect.top, -4000)}</>}
          {inspect.sizable && number("Breite", "width", inspect.width, 1)}
          {inspect.sizable && (free || inspect.picture) && number("Höhe", "height", inspect.height, 1)}
          {number("Ecken", "border-radius", inspect.radius)}
          {number("Innen oben/unten", "padding-block", inspect.paddingBlock)}
          {number("Innen links/rechts", "padding-inline", inspect.paddingInline)}
          {!free && <>{number("Abstand davor", "margin-block-start", inspect.marginStart, -4000)}{number("Abstand danach", "margin-block-end", inspect.marginEnd, -4000)}</>}
        </div>
        </>}
        <div className="prop-actions">
          <button type="button" disabled={!inspect.before} onClick={() => onOp({ op: "move", id, next: inspect.before!, side: "before" })} title={free || svg ? undefined : "Alt + Pfeil nach oben"}>{back}</button>
          <button type="button" disabled={!inspect.after} onClick={() => onOp({ op: "move", id, next: inspect.after!, side: "after" })} title={free || svg ? undefined : "Alt + Pfeil nach unten"}>{front}</button>
          <button type="button" onClick={() => onOp({ op: "duplicate", id })} title="Strg + D">Duplizieren</button>
          <button type="button" onClick={() => onOp({ op: "delete", id })} title="Entf">Löschen</button>
        </div>
      </>}
      {svg && !inspect.fixed && <p className="hint">Alt + Pfeil verschiebt, Alt + Plus und Alt + Minus ändern die Größe.</p>}
      {!free && !svg && <p className="hint">Gilt für alle Breiten.</p>}
    </fieldset></Swatches></Refused>
  );
}
