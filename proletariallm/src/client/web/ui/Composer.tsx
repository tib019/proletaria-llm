import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ClientMessage, UiStatus } from "../state";
import { Icon } from "./Icon";
import { modeLabel } from "./labels";

/** Von außen eingesetzter Text, z. B. „/pdf “ aus der Suche; n steigt, damit derselbe Text zweimal wirkt */
export interface Draft { text: string; n: number }

const MAX_HEIGHT = 260;

export function Composer({ running, send, online = true, draft, status, onSettings, onSearch }: {
  running: boolean; send: (message: ClientMessage) => void; online?: boolean; draft?: Draft; status?: UiStatus; onSettings?: () => void; onSearch?: () => void;
}) {
  const [text, setText] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!draft) return;
    setText(draft.text);
    field.current?.focus();
  }, [draft]);
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT)}px`;
  }, [text]);

  const canSend = online && !running && text.trim() !== "";
  const submit = () => {
    if (!canSend) return;
    send({ type: "send", text });
    setText("");
  };

  return (
    <div className="composer">
      <textarea
        ref={field} rows={1} value={text} autoFocus aria-label="Nachricht" placeholder={running ? "Der Agent arbeitet. Du kannst schon weiterschreiben." : "Auftrag oder Frage, / für Befehle und Skills"}
        onChange={(e) => { if (e.target.value === "/" && text === "" && onSearch) onSearch(); else setText(e.target.value); }}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }}
      />
      <div className="bar">
        {status && <span className="meta">{status.model.split("/").at(-1)}</span>}
        {status && <button className="chip" onClick={onSettings} title="Rechte ändern">{modeLabel(status.mode)}</button>}
        {running
          ? <button className="round" aria-label="Anhalten" title="Anhalten" onClick={() => send({ type: "stop" })}><Icon name="stop" /></button>
          : <button className="round primary" aria-label="Senden" title="Senden" disabled={!canSend} onClick={submit}><Icon name="send" /></button>}
      </div>
    </div>
  );
}
