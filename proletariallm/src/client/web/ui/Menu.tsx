import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";

const EDGE = 8;
const GAP = 4;

type Box = { top: number; bottom: number; left: number; right: number };
type Size = { width: number; height: number };

/**
 * Unter dem Knopf, sonst darüber; bündig zur Seite, an der der Knopf in seiner Zeile steht.
 * Nie über den Fensterrand: Passt es in keine Richtung, rollt das Menü.
 */
export function placeMenu(anchor: Box, row: Box, size: Size, view: Size): { top: number; left: number; maxHeight: number } {
  const below = view.height - anchor.bottom - GAP - EDGE;
  const above = anchor.top - GAP - EDGE;
  const up = size.height > below && above > below;
  const maxHeight = Math.max(0, up ? above : below);
  const top = up ? anchor.top - GAP - Math.min(size.height, maxHeight) : anchor.bottom + GAP;
  const left = anchor.left + anchor.right > row.left + row.right ? anchor.right - size.width : anchor.left;
  return { top, left: Math.max(EDGE, Math.min(left, view.width - size.width - EDGE)), maxHeight };
}

/**
 * Aufklappmenü an einem Knopf. Schließt bei Escape, Klick daneben und wenn der Fokus hinausgeht.
 * Es liegt als Popover in der obersten Ebene, sonst schnitte es die rollende Seitenleiste ab.
 */
export function Menu({ label, className = "", onClose, children }: { label: string; className?: string; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const items = () => [...(box.current?.querySelectorAll<HTMLElement>("[role^=menuitem]:not(:disabled)") ?? [])];
  const close = useRef(onClose);
  close.current = onClose;
  useLayoutEffect(() => {
    const menu = box.current!;
    const row = menu.parentElement!;
    menu.showPopover?.();
    const place = () => {
      const anchor = row.querySelector(':scope > [aria-expanded="true"]') ?? menu.previousElementSibling ?? row;
      const size = { width: menu.offsetWidth, height: menu.scrollHeight + menu.offsetHeight - menu.clientHeight };
      const at = placeMenu(anchor.getBoundingClientRect(), row.getBoundingClientRect(), size, { width: innerWidth, height: innerHeight });
      Object.assign(menu.style, { top: `${at.top}px`, left: `${at.left}px`, maxHeight: `${at.maxHeight}px` });
    };
    place();
    // Eine zweite Seite oder nachgeladene Einträge ändern die Höhe, Rollen verschiebt den Knopf
    const content = new MutationObserver(place);
    content.observe(menu, { childList: true, subtree: true, characterData: true });
    addEventListener("scroll", place, true);
    addEventListener("resize", place);
    return () => {
      content.disconnect();
      removeEventListener("scroll", place, true);
      removeEventListener("resize", place);
    };
  }, []);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    items()[0]?.focus();
    const outside = (e: PointerEvent) => { if (!box.current?.parentElement?.contains(e.target as Node)) close.current(); };
    addEventListener("pointerdown", outside);
    return () => {
      removeEventListener("pointerdown", outside);
      // Nur zurückgeben, wenn niemand anderes den Fokus bekommen hat
      if (!document.activeElement || document.activeElement === document.body) before?.focus();
    };
  }, []);
  return (
    <div ref={box} popover="manual" className={`menu ${className}`} role="menu" aria-label={label}
      onBlur={(e) => {
        // Ohne Ziel (Eintrag verschwunden, Klick ins Leere) bleibt es offen; den Klick daneben fängt „outside“
        if (e.relatedTarget && !box.current?.parentElement?.contains(e.relatedTarget)) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); return; }
        const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
        if (!step) return;
        e.preventDefault();
        const all = items();
        all[(all.indexOf(document.activeElement as HTMLElement) + step + all.length) % all.length]?.focus();
      }}>
      {children}
    </div>
  );
}
