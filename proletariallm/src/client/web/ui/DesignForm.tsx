import { useRef, useState } from "react";
import type { ClientMessage, UiUpload } from "../state";
import { Icon } from "./Icon";
import { IMAGE_TYPES, pickImages, toUpload } from "./images";

export interface DesignInput { kind: "webseite" | "app"; title: string; purpose: string; audience: string; tone: string }
type Create = Extract<ClientMessage, { type: "design_create" }>;

/** Der Auftrag aus dem Formular; ohne Titel oder Zweck gibt es keinen. */
export function designRequest(input: DesignInput, images: UiUpload[]): Create | undefined {
  const [title, purpose] = [input.title.trim(), input.purpose.trim()];
  if (!title || !purpose) return undefined;
  return { type: "design_create", kind: input.kind, title, purpose, audience: input.audience.trim(), tone: input.tone.trim(), ...(images.length ? { images } : {}) };
}

const KINDS = [["webseite", "Webseite", "Eine Seite zum Lesen und Handeln"], ["app", "App", "Mehrere Ansichten, klickbar"]] as const;

export function DesignForm({ send, locked, vision }: { send: (message: ClientMessage) => void; locked?: string; vision?: boolean }) {
  const [input, setInput] = useState<DesignInput>({ kind: "webseite", title: "", purpose: "", audience: "", tone: "" });
  const [image, setImage] = useState<UiUpload>();
  const [problem, setProblem] = useState("");
  const [preparing, setPreparing] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const set = (change: Partial<DesignInput>) => setInput((old) => ({ ...old, ...change }));
  const request = designRequest(input, image ? [image] : []);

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
          <label key={kind}><input type="radio" name="kind" checked={input.kind === kind} onChange={() => set({ kind })} /><span>{name}<small>{hint}</small></span></label>
        ))}
      </fieldset>
      <label className="field">Titel<input value={input.title} maxLength={80} required onChange={(e) => set({ title: e.target.value })} placeholder="Lesekreis Harburg" /></label>
      <label className="field">Zweck<textarea rows={3} value={input.purpose} maxLength={2000} required onChange={(e) => set({ purpose: e.target.value })} placeholder="Was soll man dort erfahren oder tun können?" /></label>
      <div className="pair">
        <label className="field"><span>Für wen <small>freiwillig</small></span><input value={input.audience} maxLength={200} onChange={(e) => set({ audience: e.target.value })} /></label>
        <label className="field"><span>Ton <small>freiwillig</small></span><input value={input.tone} maxLength={200} onChange={(e) => set({ tone: e.target.value })} placeholder="ruhig, sachlich" /></label>
      </div>
      <div className="actions">
        {image
          ? <span className="template"><img src={`data:${image.type};base64,${image.data}`} alt="" />{image.name}<button type="button" className="round" aria-label="Vorlage entfernen" onClick={() => setImage(undefined)}><Icon name="cross" /></button></span>
          : vision !== false && <button type="button" disabled={preparing} onClick={() => picker.current?.click()}>Bild als Vorlage</button>}
        <input ref={picker} type="file" hidden accept={IMAGE_TYPES.join(",")} onChange={(e) => { void attach(e.target.files); e.target.value = ""; }} />
        <button className="primary" disabled={!request || Boolean(locked) || preparing}>Entwerfen</button>
      </div>
      <p className="hint" role="status">{locked || problem}</p>
    </form>
  );
}
