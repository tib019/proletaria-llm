import { useEffect, useRef, useState } from "react";
import type { ExportFormat } from "@/core/design/formats";
import { Icon } from "./Icon";

export interface ExportChoice { format: ExportFormat; width?: number; label: string; hint?: string }

export function ExportMenu({ more = [], choices, busy, disabled, onChoose }: { /** weitere Wege aus dem Entwurf heraus, unter den Formaten */ more?: Array<{ label: string; hint?: string; run: () => void }>; choices: ExportChoice[]; busy?: string; disabled: boolean; onChoose: (choice: ExportChoice) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (event: Event) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    // Ein Klick in die Vorschau kommt hier nicht an, nimmt dem Fenster aber den Fokus
    const blur = () => setOpen(false);
    addEventListener("pointerdown", away);
    addEventListener("blur", blur);
    return () => { removeEventListener("pointerdown", away); removeEventListener("blur", blur); };
  }, [open]);
  return (
    <div className="export" ref={box} onKeyDown={(e) => { if (e.key === "Escape" && open) { e.stopPropagation(); setOpen(false); button.current?.focus(); } }} onBlur={(e) => { if (e.relatedTarget && !box.current?.contains(e.relatedTarget as Node)) setOpen(false); }}>
      <button ref={button} aria-expanded={open} disabled={disabled || busy !== undefined} onClick={() => setOpen(!open)}>{busy ?? "Speichern"} <Icon name="chevron" className="open" /></button>
      <div className="export-list" hidden={!open}>
        {choices.map((choice) => (
          <button key={choice.label} className="quiet" onClick={() => { setOpen(false); onChoose(choice); }}>{choice.label}{choice.hint && <small>{choice.hint}</small>}</button>
        ))}
        {more.length > 0 && <hr />}
        {more.map(({ label, hint, run }) => <button key={label} className="quiet" onClick={() => { setOpen(false); run(); }}>{label}{hint && <small>{hint}</small>}</button>)}
      </div>
    </div>
  );
}
