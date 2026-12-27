import { useEffect, useId, useRef, useState } from "react";

export interface PaletteEntry { id: string; label: string; hint: string; run?: () => void }

const MAX_SHOWN = 60;

export function matches(entries: PaletteEntry[], query: string): PaletteEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return entries.filter((entry) => { const text = `${entry.label} ${entry.hint}`.toLowerCase(); return words.every((word) => text.includes(word)); });
}

export function Palette({ entries, initial = "", onClose }: { entries: PaletteEntry[]; initial?: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [query, setQuery] = useState(initial);
  const [active, setActive] = useState(0);
  const base = useId();
  const found = matches(entries, query);
  const shown = found.slice(0, MAX_SHOWN);

  useEffect(() => { const el = dialog.current; if (el && !el.open) el.showModal(); }, []);
  useEffect(() => { list.current?.children[active]?.scrollIntoView({ block: "nearest" }); }, [active]);

  const choose = (entry?: PaletteEntry) => { if (!entry) return; onClose(); entry.run?.(); };
  const move = (step: number) => { if (shown.length) setActive((active + step + shown.length) % shown.length); };

  return (
    <dialog ref={dialog} className="palette" aria-label="Suchen" onClose={onClose} onClick={(e) => { if (e.target === dialog.current) onClose(); }}>
      <input
        autoFocus value={query} placeholder="Befehle, Skills und Sitzungen suchen" role="combobox" aria-label="Suchen" aria-expanded="true" aria-controls={`${base}-list`}
        aria-activedescendant={shown[active] ? `${base}-${active}` : undefined}
        onChange={(e) => { setQuery(e.target.value); setActive(0); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); move(1); }
          else if (e.key === "ArrowUp") { e.preventDefault(); move(-1); }
          else if (e.key === "Enter") { e.preventDefault(); choose(shown[active]); }
        }}
      />
      <ul ref={list} id={`${base}-list`} role="listbox" aria-label="Treffer">
        {shown.map((entry, i) => (
          <li key={entry.id} id={`${base}-${i}`} role="option" aria-selected={i === active} onMouseMove={() => setActive(i)} onClick={() => choose(entry)}>
            <span>{entry.label}</span><small>{entry.hint}</small>
          </li>
        ))}
      </ul>
      {shown.length === 0 && <p className="hint">Nichts gefunden.</p>}
      {found.length > shown.length && <p className="hint">{found.length - shown.length} weitere, tippe genauer.</p>}
    </dialog>
  );
}
