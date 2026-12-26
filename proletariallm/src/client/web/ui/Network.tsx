import { useEffect, useMemo, useState } from "react";
import { Loaded, TOPIC_NOTE, type Database } from "./Archive";
import { layout, MEDIA_SHARE, TOPIC_SHARE, type GraphData } from "./graph";

/** Breite der Zeichenfläche; das SVG skaliert waagerecht mit dem Fenster */
const WIDTH = 760;
const percent = (share: number) => `${share * 100}%`;

export function Network({ data, selected, onSelect, onTopic }: { data: GraphData; selected: string | null; onSelect: (id: string | null) => void; onTopic: (id: string) => void }) {
  const placed = useMemo(() => layout(data, WIDTH), [data]);
  if (data.topics.length === 0) return <p className="hint">Noch keine Themen. Neue Artikel liest anti-ki mit <code>ingest --rss --graph</code> ein.</p>;

  const active = (edge: { medium: string; topic: string }) => edge.medium === selected || edge.topic === selected;
  const linked = new Set(data.edges.filter(active).flatMap((e) => [e.medium, e.topic]));
  const names = new Map([...data.media.map((m) => [m.id, m.name] as const), ...data.topics.map((t) => [t.id, t.label] as const)]);
  const topic = data.topics.find((t) => t.id === selected);
  const connections = data.edges.filter(active).sort((a, b) => b.posts - a.posts);
  const node = (id: string, y: number, name: string, posts: number, side: "medium" | "topic") => (
    <button key={id} className={`node ${side}`} style={{ top: y, width: percent(side === "medium" ? MEDIA_SHARE : TOPIC_SHARE) }} title={name}
      aria-pressed={id === selected} data-dim={selected !== null && !linked.has(id) && id !== selected ? "true" : undefined} onClick={() => onSelect(id === selected ? null : id)}>
      <span className="name">{name}</span><span className="value">{posts}</span>
    </button>
  );

  return (
    <>
      <div className="network" style={{ height: placed.height }} onKeyDown={(e) => { if (e.key === "Escape" && selected !== null) { e.stopPropagation(); onSelect(null); } }}>
        <svg viewBox={`0 0 ${WIDTH} ${placed.height}`} preserveAspectRatio="none" aria-hidden="true">
          {/* Ausgewählte zuletzt, damit sie oben liegen */}
          {[...placed.edges].sort((a, b) => Number(active(a)) - Number(active(b))).map((e) => (
            <path key={`${e.medium} ${e.topic}`} d={e.path} strokeWidth={e.width} data-active={active(e) ? "true" : undefined} data-dim={selected !== null && !active(e) ? "true" : undefined} />
          ))}
        </svg>
        <div className="side" role="group" aria-label="Medien">{data.media.map((m, i) => node(m.id, placed.media[i]!.y, m.name, m.posts, "medium"))}</div>
        <div className="side" role="group" aria-label="Themen">{data.topics.map((t, i) => node(t.id, placed.topics[i]!.y, t.label, t.posts, "topic"))}</div>
      </div>
      <p className="hint">{data.topics.length} von {data.total_topics} Themen. Je dicker die Linie, desto mehr Artikel. {TOPIC_NOTE}</p>
      {selected !== null && names.has(selected) && (
        <section aria-live="polite">
          <h2>{names.get(selected)}</h2>
          <ul className="figures">
            {connections.map((e) => {
              const other = topic ? e.medium : e.topic;
              return <li key={other}><span className="name">{names.get(other)}</span><span className="value">{e.posts} Artikel</span></li>;
            })}
          </ul>
          {topic && <button className="again" onClick={() => onTopic(topic.id)}>Artikel ansehen</button>}
        </section>
      )}
    </>
  );
}

export function NetworkView({ database, onTopic }: { database: Database; onTopic: (id: string) => void }) {
  const [limit, setLimit] = useState("20");
  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => setSelected(null), [limit]);
  return (
    <>
      <div className="filters">
        <label>Zeige <select value={limit} onChange={(e) => setLimit(e.target.value)}><option value="20">die 20 häufigsten Themen</option><option value="40">die 40 häufigsten Themen</option><option value="200">alle Themen</option></select></label>
      </div>
      <Loaded<GraphData> query={`graph?limit=${limit}`} database={database}>{(data) => <Network data={data} selected={selected} onSelect={setSelected} onTopic={onTopic} />}</Loaded>
    </>
  );
}
