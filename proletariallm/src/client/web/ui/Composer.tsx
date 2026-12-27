import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ClientMessage, UiStatus, UiUpload } from "../state";
import { Icon } from "./Icon";
import { IMAGE_TYPES, pickImages, toUpload } from "./images";
import { modeLabel } from "./labels";

/** Von außen eingesetzter Text, z. B. „/pdf “ aus der Suche; n steigt, damit derselbe Text zweimal wirkt */
/** below: unter das, was schon im Feld steht */
export interface Draft { text: string; images?: UiUpload[]; n: number; below?: true }
export const draftText = (current: string, { text, below }: Draft): string => (below && current.trim() ? `${current.trimEnd()}\n\n${text}` : text);

/** Ein Befehl aus der Suche bringt keine Bilder mit und lässt angehängte stehen. */
export const draftImages = (current: UiUpload[], draft: Draft): UiUpload[] => draft.images ?? current;

const hasFiles = (data: DataTransfer | null) => data?.types.includes("Files") ?? false;

const MAX_HEIGHT = 260;

export function Composer({ running, send, online = true, draft, vision, status, onSettings, onSearch, onSend, locked, placeholder }: {
  running: boolean; send: (message: ClientMessage) => void; online?: boolean; draft?: Draft; vision?: boolean; status?: UiStatus; onSettings?: () => void; onSearch?: () => void;
  /** eigener Weg statt des Auftrags an den Agenten */
  onSend?: (text: string, images: UiUpload[]) => void;
  /** Grund, warum gerade nichts gesendet werden kann */
  locked?: string;
  placeholder?: string;
}) {
  const [text, setText] = useState(draft?.text ?? "");
  const [images, setImages] = useState<UiUpload[]>(draft?.images ?? []);
  /** Bilder, die gerade verkleinert werden */
  const [preparing, setPreparing] = useState(0);
  const [problem, setProblem] = useState("");
  const [dropping, setDropping] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!draft) return;
    setText((current) => draftText(current, draft));
    setImages((current) => draftImages(current, draft));
    field.current?.focus();
  }, [draft]);
  // Sonst öffnet das Fenster eine Datei, die neben dem Feld landet, und die Seite ist weg
  useEffect(() => {
    const keep = (e: DragEvent) => { if (hasFiles(e.dataTransfer)) e.preventDefault(); };
    addEventListener("dragover", keep);
    addEventListener("drop", keep);
    return () => { removeEventListener("dragover", keep); removeEventListener("drop", keep); };
  }, []);
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT)}px`;
  }, [text]);

  const attach = async (files: Iterable<File>) => {
    const picked = pickImages(files, images.length + preparing);
    setProblem(picked.problem ?? "");
    setPreparing((n) => n + picked.files.length);
    const results = await Promise.allSettled(picked.files.map(toUpload));
    setPreparing((n) => n - picked.files.length);
    setImages((current) => [...current, ...results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []))]);
    const failed = results.find((r) => r.status === "rejected");
    if (failed) setProblem((failed.reason as Error).message);
  };
  const remove = (index: number) => {
    setImages((current) => current.filter((_, i) => i !== index));
    setProblem("");
    field.current?.focus();
  };

  const blind = vision === false && images.length > 0;
  const canSend = online && !running && !locked && !blind && preparing === 0 && (text.trim() !== "" || images.length > 0);
  const hint = preparing > 0 ? "Bild wird vorbereitet …" : blind ? "Dieses Modell kann keine Bilder sehen." : problem || (locked ?? "");
  const submit = () => {
    if (!canSend) return;
    if (onSend) onSend(text, images);
    else send({ type: "send", text, ...(images.length ? { images } : {}) });
    setText("");
    setImages([]);
    setProblem("");
  };

  return (
    <div
      className={`composer${dropping ? " dropping" : ""}`}
      onDragOver={(e) => { if (hasFiles(e.dataTransfer)) setDropping(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false); }}
      onDrop={(e) => { setDropping(false); if (hasFiles(e.dataTransfer)) { e.preventDefault(); void attach(e.dataTransfer.files); } }}
    >
      {images.length > 0 && (
        <ul className="previews">
          {images.map((image, i) => (
            <li key={i}>
              <img src={`data:${image.type};base64,${image.data}`} alt={image.name} />
              <button className="round" aria-label={`${image.name} entfernen`} title="Entfernen" onClick={() => remove(i)}><Icon name="cross" /></button>
            </li>
          ))}
        </ul>
      )}
      <p className="hint" role="status">{hint}</p>
      <textarea
        ref={field} rows={1} value={text} autoFocus aria-label="Nachricht" placeholder={running ? "Der Agent arbeitet. Du kannst schon weiterschreiben." : placeholder ?? "Auftrag oder Frage, / für Befehle und Skills"}
        onChange={(e) => { if (e.target.value === "/" && text === "" && onSearch) onSearch(); else setText(e.target.value); }}
        onPaste={(e) => {
          const files = [...e.clipboardData.files].filter((file) => file.type.startsWith("image/"));
          // Word und Excel legen zum Text ein Bild dazu; dann ist der Text gemeint
          if (files.length === 0 || e.clipboardData.types.includes("text/plain")) return;
          e.preventDefault();
          void attach(files);
        }}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }}
      />
      <div className="bar">
        <button className="round attach" aria-label="Bild anhängen" title="Bild anhängen" onClick={() => picker.current?.click()}><Icon name="image" /></button>
        <input ref={picker} type="file" multiple hidden accept={IMAGE_TYPES.join(",")} onChange={(e) => { void attach([...e.target.files ?? []]); e.target.value = ""; field.current?.focus(); }} />
        {status && <span className="meta">{status.model.split("/").at(-1)}</span>}
        {status && <button className="chip" onClick={onSettings} title="Rechte ändern">{modeLabel(status.mode)}</button>}
        {running
          ? <button className="round" aria-label="Anhalten" title="Anhalten" onClick={() => send({ type: "stop" })}><Icon name="stop" /></button>
          : <button className="round primary" aria-label="Senden" title="Senden" disabled={!canSend} onClick={submit}><Icon name="send" /></button>}
      </div>
    </div>
  );
}
