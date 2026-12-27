import { useRef, useState } from "react";
import type { ClientMessage, UiDesignKind, UiUpload } from "../state";
import { Icon } from "./Icon";
import { IMAGE_TYPES, pickImages, toUpload } from "./images";

export interface DesignInput { kind: UiDesignKind; title: string; purpose: string; audience: string; tone: string; size?: { width: number; height: number }; variants?: 1 | 3; check?: boolean; style?: boolean }
type Create = Extract<ClientMessage, { type: "design_create" }>;

export const MAX_PURPOSE = 6000;
const MIN_SIDE = 64;
const MAX_SIDE = 4000;
const isSide = (value: number) => Number.isInteger(value) && value >= MIN_SIDE && value <= MAX_SIDE;

/** Der Auftrag aus dem Formular; ohne Titel oder Zweck gibt es keinen. blank: leere Canvas, die braucht keinen Zweck */
export function designRequest(input: DesignInput, images: UiUpload[], blank = false): Create | undefined {
  const [title, purpose] = [input.title.trim(), input.purpose.trim()];
  const { kind, size } = input;
  if (!title || (blank ? kind !== "canvas" : !purpose)) return undefined;
  if (kind === "canvas" && !(size && isSide(size.width) && isSide(size.height))) return undefined;
  return { type: "design_create", kind, ...(kind === "canvas" ? { size } : {}), ...(blank ? { blank } : input.variants ? { variants: input.variants } : {}), ...(!blank && input.check === false ? { check: false } : {}), ...(input.style === false ? { style: false } : {}), title, purpose, audience: input.audience.trim(), tone: input.tone.trim(), ...(images.length ? { images } : {}) };
}

const KINDS = [["webseite", "Webseite", "Eine Seite zum Lesen und Handeln"], ["app", "App", "Mehrere Ansichten, klickbar"], ["canvas", "Canvas", "Eine feste Fläche, frei belegbar"], ["logo", "Logo", "Ein Zeichen oder Schriftzug"]] as const;
const SIZES = [["Quadrat", 1080, 1080], ["Hochformat", 1080, 1350], ["Folie", 1920, 1080], ["Blatt A4", 794, 1123]] as const;

export function DesignForm({ send, locked, vision, styled = false }: { /** Es gibt einen Stil in diesem Ordner */ styled?: boolean; send: (message: ClientMessage) => void; locked?: string; vision?: boolean }) {
  const [input, setInput] = useState<DesignInput>({ kind: "webseite", title: "", purpose: "", audience: "", tone: "", size: { width: 1080, height: 1080 }, variants: 1 });
  const [image, setImage] = useState<UiUpload>();
  const [problem, setProblem] = useState("");
  const [preparing, setPreparing] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const set = (change: Partial<DesignInput>) => setInput((old) => ({ ...old, ...change }));
  const request = designRequest(input, image ? [image] : []);
  const blank = designRequest(input, [], true);
  const size = input.size!;

  const attach = async (files: FileList | null) => {
    const picked = pickImages(files ?? [], 0);
    setProblem(picked.problem ?? "");
    if (!picked.files[0]) return;
    setPreparing(true);
    try { setImage(await toUpload(picked.files[0])); }
    catch (error) { setProblem((error as Error).message); }
    finally { setPreparing(false); }
  };

  return (
    <form className="design-form" onSubmit={(e) => { e.preventDefault(); if (request && !locked && !preparing) send(request); }}>
      <fieldset>
        <legend>Art</legend>
        {KINDS.map(([kind, name, hint]) => (
          <label key={kind}><input type="radio" name="kind" checked={input.kind === kind} onChange={() => set({ kind, variants: kind === "logo" ? 3 : 1 })} /><span>{name}<small>{hint}</small></span></label>
        ))}
      </fieldset>
      {input.kind === "canvas" && (
        <div className="sizes">
          <div className="segments" role="group" aria-label="Größe">
            {SIZES.map(([name, width, height]) => <button key={name} type="button" aria-pressed={size.width === width && size.height === height} title={`${width} × ${height} Pixel`} onClick={() => set({ size: { width, height } })}>{name}</button>)}
          </div>
          <label>Breite<input type="number" min={MIN_SIDE} max={MAX_SIDE} required value={size.width || ""} onChange={(e) => set({ size: { ...size, width: Number(e.target.value) } })} /></label>
          <label>Höhe<input type="number" min={MIN_SIDE} max={MAX_SIDE} required value={size.height || ""} onChange={(e) => set({ size: { ...size, height: Number(e.target.value) } })} /></label>
        </div>
      )}
      <label className="field">Titel<input value={input.title} maxLength={80} required onChange={(e) => set({ title: e.target.value })} placeholder="Lesekreis Harburg" /></label>
      <label className="field">Zweck<textarea rows={3} value={input.purpose} maxLength={MAX_PURPOSE} required onChange={(e) => set({ purpose: e.target.value })} placeholder={input.kind === "logo" ? "Wofür steht es, und was soll es ausdrücken?" : "Was soll man dort erfahren oder tun können?"} /></label>
      <div className="pair">
        <label className="field"><span>Für wen <small>freiwillig</small></span><input value={input.audience} maxLength={200} onChange={(e) => set({ audience: e.target.value })} /></label>
        <label className="field"><span>Ton <small>freiwillig</small></span><input value={input.tone} maxLength={200} onChange={(e) => set({ tone: e.target.value })} placeholder="ruhig, sachlich" /></label>
      </div>
      <div className="choice">
        <span id="varianten">Varianten <small>zum Vergleichen, eine nach der anderen</small></span>
        <div className="segments" role="group" aria-labelledby="varianten">
          {([1, 3] as const).map((count) => <button key={count} type="button" aria-pressed={input.variants === count} onClick={() => set({ variants: count })}>{count}</button>)}
        </div>
      </div>
      {styled && (
        <label className="choice">
          <span>Stil dieses Ordners verwenden <small>Farben, Schriften und Logo von unten</small></span>
          <input type="checkbox" checked={input.style !== false} onChange={(e) => set({ style: e.target.checked })} />
        </label>
      )}
      {vision !== false && input.variants !== 3 && (
        <label className="choice">
          <span>Selbst prüfen <small>Das Modell sieht sich den ersten Entwurf an und bessert nach. Dauert etwa eine halbe Minute länger.</small></span>
          <input type="checkbox" checked={input.check !== false} onChange={(e) => set({ check: e.target.checked })} />
        </label>
      )}
      <div className="actions">
        {image
          ? <span className="template"><img src={`data:${image.type};base64,${image.data}`} alt="" />{image.name}<button type="button" className="round" aria-label="Vorlage entfernen" onClick={() => setImage(undefined)}><Icon name="cross" /></button></span>
          : vision !== false && <button type="button" disabled={preparing} onClick={() => picker.current?.click()}>Bild als Vorlage</button>}
        <input ref={picker} type="file" hidden accept={IMAGE_TYPES.join(",")} onChange={(e) => { void attach(e.target.files); e.target.value = ""; }} />
        {input.kind === "canvas" && <button type="button" className="blank-start" disabled={!blank} onClick={() => blank && send(blank)} title="Leere Fläche, ohne Modell">Leer beginnen</button>}
        <button className="primary" disabled={!request || Boolean(locked) || preparing}>Entwerfen</button>
      </div>
      <p className="hint" role="status">{locked || problem}</p>
    </form>
  );
}
