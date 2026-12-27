import { useEffect, useRef, useState } from "react";
import type { ClientMessage, UiDesign } from "../state";
import type { Page } from "./DesignPreview";

const FRAMES = { webseite: { width: 1280, height: 900 }, app: { width: 390, height: 844 }, canvas: { width: 1080, height: 1080 }, logo: { width: 800, height: 800 } };

function Card({ design, version }: { design: UiDesign; version: number }) {
  const [page, setPage] = useState<Omit<Page, "mode">>();
  const [problem, setProblem] = useState("");
  const [room, setRoom] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const { name } = design;
  useEffect(() => {
    const stop = new AbortController();
    fetch(`/api/design/preview?${new URLSearchParams({ name, mode: "ansehen", version: String(version) })}`, { signal: stop.signal })
      .then(async (r) => { if (!r.ok) throw new Error(await r.text()); setPage((await r.json()) as Omit<Page, "mode">); })
      .catch((error: Error) => { if (!stop.signal.aborted) setProblem(error.message); });
    return () => stop.abort();
  }, [name, version]);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setRoom(entry.contentRect.width));
    if (box.current) observer.observe(box.current);
    return () => observer.disconnect();
  }, []);
  // Ein Logo hat eigene Einheiten: auf 800 Pixel Breite bringen
  const { size } = page ?? {};
  const frame = size ? { width: 800, height: Math.round((800 * size.height) / size.width) } : design.size ?? FRAMES[design.kind];
  return (
    <div ref={box} className="variant-frame" style={{ aspectRatio: `${frame.width} / ${frame.height}` }}>
      {problem ? <p className="hint">{problem}</p> : page && room > 0 && <iframe title={`Variante ${version}`} inert tabIndex={-1} sandbox="allow-scripts" srcDoc={page.html} style={{ width: frame.width, height: frame.height, scale: String(room / frame.width) }} />}
    </div>
  );
}

export function DesignVariants({ design, busy, problem, send }: { design: UiDesign; busy: boolean; problem?: string; send: (message: ClientMessage) => void }) {
  const { ready, coming } = design.variants!;
  return (
    <section className="design-view variants" aria-label="Varianten">
      <header>
        <h2>Varianten</h2>
        <p className="hint" role="status">{coming.length > 0 ? `${ready.length} von ${ready.length + coming.length} fertig. Dauert zusammen etwa ${design.kind === "logo" ? "zwei bis vier" : "sechs bis zwölf"} Minuten.` : "Nimm eine, dann kannst du sie weiter ändern. Die anderen bleiben als Fassungen."}</p>
        {problem && <p className="notice error" role="alert">{problem}</p>}
      </header>
      <div className="variant-list">
        {ready.map(({ version, title }) => (
          <article key={version}>
            <Card design={design} version={version} />
            <footer><h3>{title}</h3><button className="primary" disabled={busy} onClick={() => send({ type: "design_pick", name: design.name, version })}>Diese nehmen</button></footer>
          </article>
        ))}
        {coming.map((title, i) => (
          <article key={title} className="coming">
            <div className="variant-frame" style={{ aspectRatio: design.kind === "logo" ? "2 / 1" : `${(design.size ?? FRAMES[design.kind]).width} / ${(design.size ?? FRAMES[design.kind]).height}` }}><p className="hint">{i === 0 ? <><span className="pulse" />entsteht …</> : "kommt danach"}</p></div>
            <footer><h3>{title}</h3></footer>
          </article>
        ))}
      </div>
    </section>
  );
}
