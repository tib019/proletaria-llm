export interface GraphData {
  media: Array<{ id: string; name: string; posts: number }>;
  topics: Array<{ id: string; label: string; posts: number; media: number }>;
  edges: Array<{ medium: string; topic: string; posts: number }>;
  total_topics: number;
}
export interface Placed { id: string; x: number; y: number }

/** Höhe einer Zeile; die Namen sind Knöpfe und brauchen den Platz */
export const ROW = 30;
/** Anteil der Breite je Namensspalte, dazwischen laufen die Linien */
export const MEDIA_SHARE = 0.24;
export const TOPIC_SHARE = 0.42;
const MIN_WIDTH = 1;
const MAX_WIDTH = 7;

/**
 * Zwei Spalten: Medien links, Themen rechts, die kürzere mittig zur längeren.
 * Fest statt schwebend, damit dieselben Daten immer gleich aussehen.
 */
export function layout(data: GraphData, width: number) {
  const height = Math.max(data.media.length, data.topics.length) * ROW;
  const column = (ids: string[], x: number): Placed[] => {
    // Medien verteilen sich über die ganze Höhe, sonst drängen sich ihre Linien
    const gap = ids.length ? Math.min(height / ids.length, ROW * 2) : 0;
    const top = (height - gap * ids.length) / 2;
    return ids.map((id, i) => ({ id, x, y: top + gap * (i + 0.5) }));
  };
  const media = column(data.media.map((m) => m.id), width * MEDIA_SHARE);
  const topics = column(data.topics.map((t) => t.id), width * (1 - TOPIC_SHARE));
  const from = new Map(media.map((m) => [m.id, m]));
  const to = new Map(topics.map((t) => [t.id, t]));
  const most = data.edges.reduce((max, e) => Math.max(max, e.posts), 1);
  const edges = data.edges.flatMap((edge) => {
    const a = from.get(edge.medium);
    const b = to.get(edge.topic);
    if (!a || !b) return [];
    const middle = (a.x + b.x) / 2;
    return [{
      ...edge,
      path: `M${a.x} ${a.y}C${middle} ${a.y} ${middle} ${b.y} ${b.x} ${b.y}`,
      width: most === 1 ? MIN_WIDTH : MIN_WIDTH + ((edge.posts - 1) / (most - 1)) * (MAX_WIDTH - MIN_WIDTH)
    }];
  });
  return { height, media, topics, edges };
}
