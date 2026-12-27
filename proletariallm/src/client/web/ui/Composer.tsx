import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ClientMessage, UiInfo, UiStatus, UiUpload } from "../state";
import { Icon } from "./Icon";
import { attachmentLabel, IMAGE_TYPES, MAX_ATTACHMENTS, MAX_UPLOAD_BYTES, pickImages, splitFiles, toUpload, withAttachments, type Attachment } from "./images";
import { modeLabel } from "./labels";
import { PlusMenu } from "./PlusMenu";

/** Von außen eingesetzter Text, z. B. „/pdf “ aus der Suche; n steigt, damit derselbe Text zweimal wirkt */
/** below: unter das, was schon im Feld steht; keep: ein Befehl kommt davor, der Text bleibt */
export interface Draft { text: string; images?: UiUpload[]; n: number; below?: true; keep?: true }
export function draftText(current: string, { text, below, keep }: Draft): string {
  if (keep) return `${text}${current.replace(/^\/\S*\s*/, "")}`;
  return below && current.trim() ? `${current.trimEnd()}\n\n${text}` : text;
}

/** Ein Befehl aus der Suche bringt keine Bilder mit und lässt angehängte stehen. */
export const draftImages = (current: UiUpload[], draft: Draft): UiUpload[] => draft.images ?? current;

const hasFiles = (data: DataTransfer | null) => data?.types.includes("Files") ?? false;

const MAX_HEIGHT = 260;

export function Composer({ running, send, online = true, draft, vision, status, info, onSettings, onSearch, onSend, locked, placeholder }: {
  running: boolean; send: (message: ClientMessage) => void; online?: boolean; draft?: Draft; vision?: boolean; onSettings?: () => void; onSearch?: (initial?: string) => void;
  /** nur beim Agenten: dann gibt es das Plus-Menü statt des Bildknopfs */
  status?: UiStatus; info?: UiInfo | null;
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
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  /** Dateien, die gerade hochgeladen werden */
  const [uploading, setUploading] = useState(0);
  const [adding, setAdding] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const agent = status !== undefined;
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

  useEffect(() => {
    if (!agent) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "u" || !box.current?.checkVisibility()) return;
      // Sonst zeigt der Browser den Quelltext der Seite
      e.preventDefault();
      picker.current?.click();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [agent]);

  // Angehängte Dateien liegen im Projekt; in einem anderen zeigt ihr Pfad ins Leere
  const cwd = useRef(status?.cwd);
  useEffect(() => {
    if (!status) return;
    if (cwd.current && cwd.current !== status.cwd) setAttachments((current) => current.filter((a) => a.kind === "Ordner"));
    cwd.current = status.cwd;
  }, [status?.cwd]);

  const addPaths = (added: Attachment[]) => setAttachments((current) => [...current, ...added].slice(0, MAX_ATTACHMENTS));
  const full = `Höchstens ${MAX_ATTACHMENTS} Anhänge.`;
  const upload = async (files: File[]) => {
    const free = Math.max(0, MAX_ATTACHMENTS - attachments.length - uploading);
    const picked = files.slice(0, free);
    if (picked.length < files.length) setProblem(full);
    setUploading((n) => n + picked.length);
    const results = await Promise.allSettled(picked.map(async (file): Promise<Attachment> => {
      if (file.size > MAX_UPLOAD_BYTES) throw new Error(`${file.name} ist zu groß, höchstens 25 MB.`);
      const response = await fetch(`/api/attach?name=${encodeURIComponent(file.name)}`, { method: "POST", body: file }).catch(() => undefined);
      if (!response?.ok) throw new Error(`${file.name}: ${(await response?.text()) || "Hochladen fehlgeschlagen."}`);
      return { kind: "Datei", path: ((await response.json()) as { path: string }).path };
    }));
    setUploading((n) => n - picked.length);
    addPaths(results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : [])));
    const failed = results.find((r) => r.status === "rejected");
    if (failed) setProblem((failed.reason as Error).message);
  };
  const addFolder = async () => {
    try {
      const response = await fetch("/api/pick-folder", { method: "POST" });
      if (!response.ok) throw new Error(await response.text());
      const { path } = (await response.json()) as { path: string | null };
      if (path) {
        if (attachments.length + uploading >= MAX_ATTACHMENTS) setProblem(full);
        else addPaths([{ kind: "Ordner", path }]);
      }
    } catch (error) { setProblem((error as Error).message); }
    field.current?.focus();
  };

  const attach = async (files: Iterable<File>) => {
    setProblem("");
    const split = agent ? splitFiles(files) : { images: [...files], others: [] };
    await Promise.all([attachImages(split.images), split.others.length ? upload(split.others) : undefined]);
  };
  const attachImages = async (files: File[]) => {
    const picked = pickImages(files, images.length + preparing);
    if (picked.problem) setProblem(picked.problem);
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
  const planned = attachments.length > 0 && /^\/plan(\s|$)/.test(text.trim());
  const canSend = online && !running && !locked && !blind && !planned && preparing === 0 && uploading === 0 && (text.trim() !== "" || images.length > 0 || attachments.length > 0);
  const hint = preparing > 0 ? "Bild wird vorbereitet …" : uploading > 0 ? "Datei wird hochgeladen …" : blind ? "Dieses Modell kann keine Bilder sehen." : planned ? "/plan nimmt keine Anhänge an." : problem || (locked ?? "");
  const submit = () => {
    if (!canSend) return;
    const message = withAttachments(text, attachments);
    if (onSend) onSend(message, images);
    else send({ type: "send", text: message, ...(images.length ? { images } : {}) });
    setText("");
    setImages([]);
    setAttachments([]);
    setProblem("");
  };

  return (
    <div
      ref={box}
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
      {attachments.length > 0 && (
        <ul className="attached" aria-label="Angehängt">
          {attachments.map((a, i) => (
            <li key={i} title={a.path}>
              <Icon name={a.kind === "Ordner" ? "folder" : "clip"} />
              <span>{attachmentLabel(a)}</span>
              <button className="round" aria-label={`${a.path} entfernen`} title="Entfernen" onClick={() => { setAttachments((current) => current.filter((_, n) => n !== i)); setProblem(""); field.current?.focus(); }}><Icon name="cross" /></button>
            </li>
          ))}
        </ul>
      )}
      <p className="hint" role="status">{hint}</p>
      <textarea
        ref={field} rows={1} value={text} autoFocus aria-label="Nachricht" placeholder={running ? "Der Agent arbeitet. Du kannst schon weiterschreiben." : placeholder ?? "Auftrag oder Frage, / für Befehle und Skills"}
        onChange={(e) => { if (e.target.value === "/" && text === "" && onSearch) onSearch("/"); else setText(e.target.value); }}
        onPaste={(e) => {
          const files = [...e.clipboardData.files].filter((file) => agent || file.type.startsWith("image/"));
          // Word und Excel legen zum Text ein Bild dazu; dann ist der Text gemeint
          if (files.length === 0 || e.clipboardData.types.includes("text/plain")) return;
          e.preventDefault();
          void attach(files);
        }}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }}
      />
      <div className="bar">
        {agent ? (
          <div className="plus">
            <button className="round attach" aria-label="Hinzufügen" aria-haspopup="menu" aria-expanded={adding} title="Hinzufügen" onClick={() => setAdding(!adding)}><Icon name="plus" /></button>
            {adding && (
              <PlusMenu
                info={info} mode={status.mode} onClose={() => setAdding(false)}
                onFiles={() => picker.current?.click()} onFolder={() => void addFolder()}
                onIssue={(prompt) => { setText((current) => draftText(current, { text: prompt, below: true, n: 0 })); field.current?.focus(); }}
                onSearch={(initial) => onSearch?.(initial)} onSettings={() => onSettings?.()} onMode={(mode) => send({ type: "set_mode", mode })}
              />
            )}
          </div>
        ) : <button className="round attach" aria-label="Bild anhängen" title="Bild anhängen" onClick={() => picker.current?.click()}><Icon name="image" /></button>}
        <input ref={picker} type="file" multiple hidden accept={agent ? undefined : IMAGE_TYPES.join(",")} onChange={(e) => { void attach([...e.target.files ?? []]); e.target.value = ""; field.current?.focus(); }} />
        {status && <span className="meta">{status.model.split("/").at(-1)}</span>}
        {status && <button className="chip" onClick={onSettings} title="Rechte ändern">{modeLabel(status.mode)}</button>}
        {running
          ? <button className="round" aria-label="Anhalten" title="Anhalten" onClick={() => send({ type: "stop" })}><Icon name="stop" /></button>
          : <button className="round primary" aria-label="Senden" title="Senden" disabled={!canSend} onClick={submit}><Icon name="send" /></button>}
      </div>
    </div>
  );
}
