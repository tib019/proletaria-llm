import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { layout, type GraphData } from "@/client/web/ui/graph";
import { Network } from "@/client/web/ui/Network";

const DATA: GraphData = {
  media: [{ id: "m1", name: "taz", posts: 3 }, { id: "m2", name: "zeit", posts: 3 }],
  topics: [{ id: "n1", label: "Ukraine-Krieg", posts: 5, media: 2 }, { id: "n2", label: "Verkehr", posts: 1, media: 1 }],
  edges: [{ medium: "m1", topic: "n1", posts: 2 }, { medium: "m2", topic: "n1", posts: 3 }, { medium: "m1", topic: "n2", posts: 1 }], total_topics: 56
};
const page = (selected: string | null) => renderToStaticMarkup(<Network data={DATA} selected={selected} onSelect={() => undefined} onTopic={() => undefined} />);

test("Anordnung: zwei Spalten ohne Überlappung, mehr Artikel ergeben dickere Linien, immer gleich", () => {
  const placed = layout(DATA, 800);
  expect(new Set(placed.media.map((m) => m.x)).size).toBe(1);
  expect(placed.media[0]!.x).toBeLessThan(placed.topics[0]!.x);
  expect(placed.topics[1]!.y - placed.topics[0]!.y).toBeGreaterThanOrEqual(24);
  expect(placed.edges[1]!.width).toBeGreaterThan(placed.edges[2]!.width);
  expect(layout(DATA, 800)).toEqual(placed);
  expect(layout({ media: [], topics: [], edges: [], total_topics: 0 }, 800).edges).toEqual([]);
});
test("Auswahl hebt nur die eigenen Verbindungen hervor", () => {
  expect(page("m2").match(/data-active="true"/g)).toHaveLength(1);
  expect(page("n1").match(/data-active="true"/g)).toHaveLength(2);
  expect(page(null)).not.toContain('data-active="true"');
});
test("Knoten sind Knöpfe mit vollständigem Namen, und was fehlt, steht da", () => {
  expect(page(null)).toMatch(/<button[^>]*aria-pressed="false"[^>]*>(?:(?!<\/button>).)*Ukraine-Krieg/);
  expect(page(null)).toContain("2 von 56 Themen");
});
