import { useState } from "react";
import { FONTS, type FontName } from "@/core/design/fonts";
import type { ClientMessage, DesignEntry, UiDesignStyle } from "../state";

const COLORS = [["grund", "Hintergrund"], ["flaeche", "Flächen"], ["text", "Schrift"], ["akzent", "Akzent"]] as const;
const PARTS = [["titel", "Überschriften"], ["text", "Text"]] as const;
const FRESH: UiDesignStyle = { colors: { grund: "#ffffff", flaeche: "#f4f4f2", text: "#1c1c1c", akzent: "#b3261e" }, fonts: { titel: "system", text: "system" }, radius: 8 };

/** proposal: aus einem Entwurf abgelesen, noch nicht gespeichert */
export function StyleForm({ saved, proposal, logos, send, onSaved }: { saved?: UiDesignStyle; proposal?: UiDesignStyle; logos: DesignEntry[]; send: (message: ClientMessage) => void; onSaved: (style: UiDesignStyle | undefined) => void }) {
  const [style, setStyle] = useState(proposal ?? saved);
  if (!style) return (
    <div className="design-style">
      <p className="hint">Farben, Schriften und Logo, die jeder neue Entwurf hier übernimmt.</p>
      <div className="actions"><button onClick={() => setStyle(FRESH)}>Stil festlegen</button></div>
    </div>
  );
  const { colors, fonts, radius } = style;
  const changed = JSON.stringify(style) !== JSON.stringify(saved);
  const save = (next: UiDesignStyle | null) => { send({ type: "design_style", style: next }); onSaved(next ?? undefined); if (!next) setStyle(undefined); };
  return (
    <form className="design-style" onSubmit={(e) => { e.preventDefault(); save(style); }}>
      <div className="style-fields">
        {COLORS.map(([name, label]) => <label key={name} className="prop">{label}<input type="color" value={colors[name]} onChange={(e) => setStyle({ ...style, colors: { ...colors, [name]: e.target.value } })} /></label>)}
        {PARTS.map(([name, label]) => (
          <label key={name} className="prop">{label}
            <select value={fonts[name]} onChange={(e) => setStyle({ ...style, fonts: { ...fonts, [name]: e.target.value as FontName } })}>{Object.entries(FONTS).map(([font, { label: text }]) => <option key={font} value={font}>{text}</option>)}</select>
          </label>
        ))}
        <label className="prop">Ecken<input type="number" min={0} max={64} required value={radius} onChange={(e) => setStyle({ ...style, radius: Math.min(64, Math.max(0, Math.round(Number(e.target.value)) || 0)) })} /></label>
        <label className="prop">Logo
          <select value={style.logo ?? ""} onChange={(e) => { const { logo: _, ...rest } = style; setStyle(e.target.value ? { ...rest, logo: e.target.value } : rest); }}>
            <option value="">ohne</option>
            {style.logo && !logos.some((d) => d.name === style.logo) && <option value={style.logo}>{style.logo}</option>}
            {logos.map((d) => <option key={d.name} value={d.name}>{d.title}</option>)}
          </select>
        </label>
      </div>
      <div className="style-sample" aria-hidden style={{ background: colors.grund, color: colors.text, fontFamily: FONTS[fonts.text].stack }}>
        <strong style={{ fontFamily: FONTS[fonts.titel].stack }}>So sieht es aus</strong>
        <div style={{ background: colors.flaeche, borderRadius: radius }}><span>Ein Absatz auf einer Fläche.</span><b style={{ background: colors.akzent, color: colors.grund, borderRadius: radius }}>Mitmachen</b></div>
      </div>
      <div className="actions">
        {saved && <button type="button" onClick={() => save(null)}>Löschen</button>}
        {!saved && <button type="button" onClick={() => setStyle(undefined)}>Verwerfen</button>}
        <button className="primary" disabled={!changed}>Stil speichern</button>
      </div>
    </form>
  );
}
