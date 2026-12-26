# Oberfläche, Stufe 3: Analyse (anti-ki) – Implementierungsplan

> **Für Claude:** REQUIRED SUB-SKILL: superpowers:executing-plans oder superpowers:subagent-driven-development. **Für ProletariaLLM:** Der Plan betrifft zwei Repos. Der Plan-Modus arbeitet nur in einem, darum müssten T01 und T02 dort als eigener Plan laufen.

**Ziel:** Im Bereich „Analyse“ prüft man einen Text auf Narrative, durchsucht Themen und Artikel, sieht das Netzwerk als Graph, zeitnahe Cluster und die Quellen.

**Aufbau:** Die Oberfläche spricht mit anti-ki über die vorhandene MCP-Anbindung, in eigenen Prozessen getrennt vom Agenten. anti-ki bekommt vier neue Abfragen. Der Stand einer Analyse liegt wie beim Plan-Lauf auf dem Server und übersteht das Neuladen.

**Technik:** wie Stufe 1 und 2, keine neuen Pakete. Der Graph ist SVG.

**Entwurf:** `docs/superpowers/specs/2026-12-26-oberflaeche-design.md`, Bereich 3.

## So sieht es aus
```text
Analyse     Text prüfen · Themen · Netzwerk · Cluster · Quellen

Text prüfen
  [ Text einfügen …                                   412 von 8000 ]
  [x] Gegennarrative dazu (dauert länger)               [ Prüfen ]

  Verspätungen im Nahverkehr          Modell ist sich sicher
    Beleg: „… auf ganzer Linie …“
    Gegennarrativ  ▸     Artikel aus dem Archiv: 3
  Warnzeichen: absolute Begriffe ohne Beleg · künstliche Dringlichkeit

Netzwerk
  zdfheute     ●━━━━━━━━━━━━━━●  Islamistischer Terrorismus   19
  tagesschau   ●────────┐ ┌───●  Ukraine-Krieg                13
  taz          ●────────┴─┴───●  Verkehrspolitik              12
```

## Gemessen am 26.12.2026
| Was | Ergebnis | Folge |
|---|---|---|
| anti-ki über MCP starten | 0,8 s | kein zweiter Dauerdienst nötig |
| eine Textanalyse | 28 s | Fortschritt und Anhalten nötig |
| andere Abfrage während einer Analyse, gleicher Prozess | blockiert | Analyse bekommt einen eigenen Prozess |
| Prozess während der Analyse beenden | Modell sofort frei (0,3 s), kein Prozess bleibt | so funktioniert „Anhalten“ |
| Neo4j aus (Docker nicht gestartet) | Fehler nach 4 s, als normale Antwort verpackt | erkennen, erklären, Startknopf |
| Datenbestand | 288 Artikel, davon 215 mit Thema, 11 Medien, 56 Themen, 147 Verbindungen, Stand 19.12. | passt als zweispaltiger Graph |
| `analyst.py` liest | nur die ersten 2000 Zeichen, ohne Hinweis | T02 |

## Festlegungen
- **MCP statt HTTP (Abweichung vom Entwurf):** Der Entwurf nahm die HTTP-API an. MCP ist schon eingerichtet und freigegeben, braucht keinen Port und keinen weiteren Schlüssel. Narrativliste und Quellen kommen wie zugesagt trotzdem auch in die HTTP-API.
- **Es läuft immer nur eines:** Agent, Plan oder Analyse. Alle teilen sich ein Modell; nebeneinander liefen sie in Zeitüberschreitungen. Themen, Netzwerk, Cluster und Quellen gehen jederzeit.
- **Cluster heißen „Zeitnah zum selben Thema“.** Die Accounts sind Redaktionen. Darunter steht: „Das ist kein Beleg für Absprachen.“ Die Modellbewertung `analyze_coordination` wird nicht angeboten, weil sie bei Redaktionen Absprachen nahelegen würde.
- **Modellaussagen sind als solche gekennzeichnet.** Vom Modell genannte Quellen stehen unter „Vom Modell genannt, ungeprüft“ und sind keine Links. Echte Artikel aus dem Archiv stehen getrennt und verlinkt. Statt Prozent steht „sicher“, „eher sicher“ oder „unsicher“, denn die Zahl ist nur eine Selbsteinschätzung.
- **Neo4j starten:** Der Knopf „Datenbank starten“ führt genau `docker desktop start` aus, nur auf Klick. Der Container `antiki-neo4j` kommt dann von selbst hoch. „Text prüfen“ und „Quellen“ gehen ohne Neo4j.
- Das Ergebnis einer Analyse bleibt bis zur nächsten oder bis zum Programmende. Es wird nicht gespeichert.
- Nicht enthalten: neue Artikel einlesen, Analysen archivieren, Export. Einlesen bleibt `antiki ingest --rss --graph`.

## Regeln für jede Aufgabe
- T01 und T02 im Repo `anti-ki`, T03 bis T07 im Repo `proletaria-llm`; in beiden auf dem Branch `feat/oberflaeche-analyse`. Kurze Pfade wie `src/…` meinen dort `proletariallm/src/…`.
- Test zuerst anlegen und scheitern sehen, dann der Code. Blöcke mit `text` legen Namen, Typen und Verhalten fest, den Rumpf schreibst du.
- Keine neuen Pakete, kein `dangerouslySetInnerHTML`, kein `any`. Im Browser aus `core` und `runtime` nur Typen importieren.
- Artikel, Adressen und Modelltexte sind fremde Daten: nur als Text anzeigen, Links nur mit `http:` oder `https:`, mit `rel="noreferrer"`.
- anti-ki: `mcp_server/tools.py` bleibt frei von Importen der Dienste auf Modulebene, Fehler kommen als `{"error": …}`. Tests ohne Neo4j, Chroma und Modell, denn die CI hat sie nicht.
- Texte deutsch, kurz, mit echten Umlauten. Zugangsdaten nie anzeigen oder ausgeben, auch nicht in Fehlermeldungen.

## Prüfbefehle
Für T01 und T02, im Ordner `anti-ki`:
```bash
.venv/Scripts/python.exe scripts/harness.py
```
Für T03 bis T07, im Ordner `proletaria-llm`:
```bash
bun run --cwd proletariallm check
bun --cwd=proletariallm test test/ui
```
Erwartet: alles grün.

## Worauf die Abnahme besonders schaut
1. Neo4j aus oder geht mittendrin aus: verständlicher Hinweis statt leerer Liste, der Rest bleibt benutzbar (T03, T05).
2. Das Modell antwortet mit kaputtem JSON, fehlenden Feldern oder falschen Typen: kein Absturz, nichts Erfundenes, der Rohtext ist lesbar (T03).
3. Anhalten in jeder Phase und Neuladen mittendrin: Schon Gefundenes bleibt, es bleibt kein Prozess übrig (T03, T04).
4. anti-ki fehlt, ist zu alt oder startet nicht: Der Bereich erklärt, was zu tun ist (T03, T05).
5. Ein Artikel enthält HTML oder eine Adresse mit `javascript:`: bleibt Text (T05).

---

# T01 – anti-ki: Graph, Artikel, Quellen und Suche

**Dateien:** `graph_db/graph_view.py` (neu), `graph_db/neo4j_client.py`, `rag/sources.py` (neu), `rag/vectorstore.py`, `mcp_server/tools.py`, `mcp_server/server.py`, `api/main.py`, `docs/project/proletariallm-mcp/mcp-einbindung.md`

**Liefert** (Werkzeuge, von T03 benutzt):
```text
network_graph(limit=20)              {media: [{id, name, posts}], topics: [{id, label, posts, media}], edges: [{medium, topic, posts}], total_topics}
network_posts(narrative_id, limit=50) {narrative_id, posts: [{text, url, source, timestamp}]}      neueste zuerst
sources()                            {sources: [{source, articles, first, last}], total}           first/last ISO oder null
rag_search(query, limit=20)          {articles: [{text, url, source, timestamp}]}
```

**Schritt 1.** Neue Datei `tests/mcp/test_views.py`:
```python
"""Reine Aufbereitung für die Oberfläche – ohne Neo4j und Chroma."""

from graph_db.graph_view import build_graph
from mcp_server import tools
from rag.sources import summarize_sources

ROWS = [
    {'medium': 'medium:taz', 'name': 'taz', 'topic': 'n1', 'label': 'Ukraine-Krieg', 'posts': 2},
    {'medium': 'medium:zeit', 'name': 'zeit', 'topic': 'n1', 'label': 'Ukraine-Krieg', 'posts': 3},
    {'medium': 'medium:taz', 'name': 'taz', 'topic': 'n2', 'label': 'Verkehr', 'posts': 1},
]


def test_graph_zaehlt_artikel_und_medien():
    graph = build_graph(ROWS, limit=20)
    assert graph['topics'] == [
        {'id': 'n1', 'label': 'Ukraine-Krieg', 'posts': 5, 'media': 2},
        {'id': 'n2', 'label': 'Verkehr', 'posts': 1, 'media': 1},
    ]
    assert graph['media'][0] == {'id': 'medium:taz', 'name': 'taz', 'posts': 3}
    assert {'medium': 'medium:zeit', 'topic': 'n1', 'posts': 3} in graph['edges']


def test_graph_begrenzt_themen_ohne_lose_enden():
    graph = build_graph(ROWS, limit=1)
    assert [t['id'] for t in graph['topics']] == ['n1']
    assert {e['topic'] for e in graph['edges']} == {'n1'}
    assert graph['total_topics'] == 2
    assert build_graph([], limit=20) == {'media': [], 'topics': [], 'edges': [], 'total_topics': 0}


def test_quellen_mit_gemischten_und_unlesbaren_zeiten():
    result = summarize_sources([
        {'source': 'taz', 'timestamp': 'Fri, 18 Dec 2026 16:24:00 +0100'},
        {'source': 'taz', 'timestamp': '2026-12-19T10:00:00+00:00'},
        {'source': 'nd', 'timestamp': 'gestern'},
        {},
    ])
    assert result['total'] == 4
    assert result['sources'][0] == {
        'source': 'taz', 'articles': 2,
        'first': '2026-12-18T15:24:00Z', 'last': '2026-12-19T10:00:00Z',
    }
    assert {'source': 'nd', 'articles': 1, 'first': None, 'last': None} in result['sources']
    assert {'source': 'unbekannt', 'articles': 1, 'first': None, 'last': None} in result['sources']


def test_suche_liefert_artikel_ohne_scheingenauen_wert():
    class Store:
        def search(self, query, k=5):
            assert (query, k) == ('Mieten', 7)
            return [{'id': 'x', 'text': 'T', 'score': 0.5,
                     'metadata': {'url': 'https://a', 'source': 'nd', 'timestamp': 'gestern'}}]

    assert tools.rag_search('Mieten', 7, store_factory=Store) == {
        'articles': [{'text': 'T', 'url': 'https://a', 'source': 'nd', 'timestamp': None}]}


def test_fehler_bleiben_antworten():
    def kaputt():
        raise RuntimeError('aus')

    assert tools.rag_search('x', store_factory=kaputt) == {'error': 'RuntimeError: aus'}
    assert tools.sources(store_factory=kaputt) == {'error': 'RuntimeError: aus'}
    assert tools.network_graph(analyzer_factory=kaputt) == {'error': 'RuntimeError: aus'}
    assert tools.network_posts('n1', analyzer_factory=kaputt) == {'error': 'RuntimeError: aus'}
```

**Schritt 2.** Umsetzen:
- `build_graph(rows, limit) -> dict` und `summarize_sources(metadatas) -> dict` sind reine Funktionen. Themen nach Artikelzahl absteigend, dann Label; Medien ebenso, dann Name. Medien zählen nur Artikel der gezeigten Themen.
- `rag/sources.py` bekommt `iso_or_none(value) -> str | None`: RSS- und ISO-Zeit nach UTC. Unlesbares ergibt `None`, nicht „jetzt“ wie `iso_timestamp` im Import.
- `NetworkAnalyzer.get_graph_rows()`:
```cypher
MATCH (a:Account)-[:POSTED]->(p:Post)-[:SPREADS]->(n:Narrative)
RETURN a.id AS medium, a.username AS name, n.id AS topic, n.label AS label, count(DISTINCT p) AS posts
```
- `NetworkAnalyzer.get_posts(narrative_id, limit)`:
```cypher
MATCH (a:Account)-[:POSTED]->(p:Post)-[:SPREADS]->(:Narrative {id: $nid})
RETURN p.text AS text, p.url AS url, a.username AS source, p.timestamp AS timestamp
ORDER BY p.timestamp DESC LIMIT $limit
```
- `AntiKIVectorStore.metadatas() -> list[dict]` liest nur Metadaten, keine Texte.
- Die vier Werkzeuge in `tools.py` und `server.py` nach dem Muster der vorhandenen. Auch der Agent sieht sie dann, darum je nur ein Satz Beschreibung.
- HTTP-API, gleiche Anmeldung und 503 wie die Nachbarn: `GET /api/network/narratives?search&limit`, `GET /api/network/graph?limit`, `GET /api/network/posts/{narrative_id}?limit`, `GET /api/rag/sources`, `GET /api/rag/search?query&limit`. Sie rufen `mcp_server.tools` auf und machen aus `{"error"}` den Status 503.
- Doku: dreizehn statt neun Werkzeuge.

**Schritt 3.** Prüfen und committen:
```bash
git add graph_db rag mcp_server api docs tests
git commit -m "feat: Graph, Artikel, Quellen und Suche für die Oberfläche"
```

---

# T02 – anti-ki: Längere Texte und Belege aus dem Archiv

**Warum:** Heute fällt alles nach 2000 Zeichen still weg. Und für Gegennarrative nennt das Modell Quellen, die niemand geprüft hat.

**Liefert:** `MAX_TEXT_CHARS = 8000` in `config/settings.py`; `analyze_narratives` gibt bei längerem Text `{"error": …}`; `generate_counter_narrative(narrative, use_archive=False)` ergänzt die Antwort um `archive: [{text, url, source, timestamp}]`, höchstens drei.

**Schritt 1.** Neue Datei `tests/mcp/test_analyse.py`:
```python
"""Textlänge und Archivbelege – ohne Modell."""

from agents import analyst
from config.settings import MAX_TEXT_CHARS
from mcp_server import tools


def test_text_bis_zur_grenze_kommt_vollstaendig_an(monkeypatch):
    seen = {}
    monkeypatch.setattr(analyst, '_call_llm', lambda prompt, **_: seen.update(p=prompt) or '{}')
    analyst.detect_narratives('a' * (MAX_TEXT_CHARS - 4) + 'ENDE')
    assert 'ENDE' in seen['p']


def test_zu_langer_text_wird_abgelehnt_statt_gekuerzt():
    out = tools.analyze_narratives('a' * (MAX_TEXT_CHARS + 1), detector=lambda *_a, **_k: {})
    assert '8000 Zeichen' in out['error']


def test_gegennarrativ_mit_belegen_aus_dem_archiv():
    seen = {}

    class Store:
        def search(self, query, k=5):
            seen['query'] = query
            return [{'text': 'T', 'metadata': {'url': 'https://a', 'source': 'nd'}}] * k

    def generator(narrative, docs=None):
        seen['docs'] = docs
        return {'counter_narrative': 'G'}

    out = tools.generate_counter_narrative({'label': 'Miete'}, use_archive=True,
                                           generator=generator, store_factory=Store)
    assert (seen['query'], len(seen['docs']), len(out['archive'])) == ('Miete', 3, 3)
    assert out['archive'][0]['url'] == 'https://a'


def test_ohne_archiv_geht_es_weiter():
    def kaputt():
        raise RuntimeError('aus')

    out = tools.generate_counter_narrative({'label': 'X'}, use_archive=True, store_factory=kaputt,
                                           generator=lambda n, docs=None: {'counter_narrative': 'G'})
    assert out == {'counter_narrative': 'G', 'archive': []}
```

**Schritt 2.** Umsetzen. Ohne `use_archive` bleiben Aufruf und Antwort wie bisher, die alten Tests gelten weiter. In `_call_llm` steigt die Zeitgrenze von 120 auf 300 s, `LLM_MAX_TOKENS` im Standard von 1024 auf 2048, sonst bricht das JSON bei langen Texten ab. Fehlermeldung wörtlich: `Text zu lang: höchstens 8000 Zeichen.`

**Schritt 3.** Prüfen und committen:
```bash
git add agents config mcp_server tests
git commit -m "feat: Texte bis 8000 Zeichen, Gegennarrative mit Archivbelegen"
```

---

# T03 – Verbindung zu anti-ki

**Dateien:** `src/client/web/anti-ki.ts` (neu), `src/client/web/state.ts` (Typen), `src/runtime/mcp/index.ts`

**Liefert:**
```text
state.ts
  UiArticle   { text: string; url: string; source: string; timestamp: string | null }
  UiCounter   { text: string; facts: string[]; claimed: string[]; archive: UiArticle[] }      claimed = vom Modell genannte Quellen
  UiNarrative { label: string; confidence: number | null; evidence: string; counter: UiCounter | null }
  UiAnalysis  { text: string; running: boolean; startedAt: number; phase: "narrative" | "gegennarrative" | null;
                outcome: "done" | "stopped" | "failed" | null; error: string; raw: string;
                narratives: UiNarrative[]; frames: string[]; topics: string[]; redFlags: string[]; sentiment: string }
  MAX_ANALYSIS_CHARS = 8000, MIN_ANALYSIS_CHARS = 20

runtime/mcp
  McpClient.clone(): McpClient      gleiche Einstellungen, eigener Prozess; close() des Originals beendet auch seine Kopien

anti-ki.ts
  type AntiKiView = "topics" | "posts" | "graph" | "clusters" | "sources" | "search"
  interface AntiKiClient { tools: Array<{ name: string }>; error?: string; connect(): Promise<void>; call(tool, args): Promise<{ content?: Array<{ type: string; text?: string }>; isError?: boolean }>; close(): void }
  class AntiKiError extends Error { reason: "missing" | "outdated" | "database" | "other" }
  class AntiKi {
    constructor(create?: () => AntiKiClient)       ohne create: "missing"
    read(view: AntiKiView, params: URLSearchParams): Promise<unknown>
    analyze(text: string, counter: boolean, signal: AbortSignal, onChange: (analysis: UiAnalysis) => void): Promise<void>
  }
```

**Schritt 1.** Neue Datei `test/ui/anti-ki.test.ts`:
```ts
import { expect, test } from "bun:test";
import { AntiKi, type AntiKiClient } from "@/client/web/anti-ki";
import type { UiAnalysis } from "@/client/web/state";

const TOOLS = ["analyze_narratives", "generate_counter_narrative", "network_narratives", "network_posts", "network_graph", "network_coordination", "sources", "rag_search"];
type Answer = unknown | ((args: Record<string, unknown>) => unknown);

function setup(answers: Record<string, Answer>, tools = TOOLS) {
  const log: string[] = [];
  let open = 0;
  const service = new AntiKi((): AntiKiClient => {
    let reject: (e: Error) => void = () => undefined;
    const closed = new Promise<never>((_, no) => { reject = no; });
    closed.catch(() => undefined);
    return {
      tools: tools.map((name) => ({ name })),
      connect: async () => { open += 1; },
      close: () => { open -= 1; reject(new Error("MCP-Server beendet")); },
      call: async (tool, args) => {
        log.push(`${tool} ${JSON.stringify(args)}`);
        const answer = answers[tool];
        const value = await Promise.race([closed, typeof answer === "function" ? answer(args) : answer]);
        return { content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value) }] };
      }
    };
  });
  return { service, log, open: () => open };
}
async function analyze(service: AntiKi, counter = false, signal = new AbortController().signal) {
  const seen: UiAnalysis[] = [];
  await service.analyze("Ein Text, der lang genug ist.", counter, signal, (a) => seen.push(a));
  return { seen, last: seen.at(-1)! };
}
const reasonOf = (work: Promise<unknown>) => work.then(() => "ok", (e: { reason?: string }) => e.reason);

test("Abfragen gehen mit geprüften Werten an das passende Werkzeug, ein Prozess für alle", async () => {
  const { service, log, open } = setup({ network_graph: { topics: [] }, network_coordination: { clusters: [] }, rag_search: { articles: [] } });
  await service.read("graph", new URLSearchParams("limit=99999"));
  await service.read("clusters", new URLSearchParams("hours=24&size=abc"));
  await service.read("search", new URLSearchParams("query=Mieten"));
  expect(log).toEqual(['network_graph {"limit":200}', 'network_coordination {"time_window_hours":24,"min_cluster_size":3}', 'rag_search {"query":"Mieten","limit":20}']);
  expect(open()).toBe(1);
});
test("Gründe: nicht eingerichtet, zu alt, Datenbank aus", async () => {
  expect(await reasonOf(new AntiKi().read("graph", new URLSearchParams()))).toBe("missing");
  expect(await reasonOf(setup({}, ["rag_stats"]).service.read("graph", new URLSearchParams()))).toBe("outdated");
  const off = setup({ network_graph: { error: "ServiceUnavailable: Couldn't connect to localhost:7687" }, sources: { error: "ValueError: x" } });
  expect(await reasonOf(off.service.read("graph", new URLSearchParams()))).toBe("database");
  expect(await reasonOf(off.service.read("sources", new URLSearchParams()))).toBe("other");
});
test("nach einem Absturz startet die nächste Abfrage einen neuen Prozess", async () => {
  let first = true;
  const { service } = setup({ sources: () => { if (first) { first = false; throw new Error("MCP-Server beendet"); } return { total: 1 }; } });
  expect(await reasonOf(service.read("sources", new URLSearchParams()))).toBe("other");
  expect(await service.read("sources", new URLSearchParams())).toEqual({ total: 1 });
});
test("Analyse: erst die Narrative, dann je Narrativ das Gegennarrativ", async () => {
  const { service, log, open } = setup({
    analyze_narratives: { narratives: [{ label: "A", confidence: 0.9, evidence: "E" }, { label: "B", confidence: 0.3 }], frames: ["F"], topics: ["T"], red_flags: ["R"], sentiment: "negativ" },
    generate_counter_narrative: { counter_narrative: "G", key_facts: ["K"], sources: ["Behauptet"], archive: [{ text: "Artikel", url: "https://a", source: "nd", timestamp: null }] }
  });
  const { seen, last } = await analyze(service, true);
  expect(seen.some((a) => a.running && a.phase === "gegennarrative" && a.narratives.length === 2)).toBe(true);
  expect(last).toMatchObject({ running: false, outcome: "done", phase: null, frames: ["F"], redFlags: ["R"], sentiment: "negativ" });
  expect(last.narratives[0]!.counter).toEqual({ text: "G", facts: ["K"], claimed: ["Behauptet"], archive: [{ text: "Artikel", url: "https://a", source: "nd", timestamp: null }] });
  expect(last.narratives[1]!.counter).toBeNull();
  expect(log.filter((l) => l.startsWith("generate"))).toHaveLength(1);
  expect(open()).toBe(0);
});
test("falsch gebaute Modellantworten stürzen nicht ab und erfinden nichts", async () => {
  const odd = setup({ analyze_narratives: { narratives: ["nur Text", { label: 5 }, null, { label: "Ok", confidence: "hoch" }], frames: "eins", topics: null, red_flags: [{ name: "x" }] } });
  const { last } = await analyze(odd.service);
  expect(last.narratives.map((n) => [n.label, n.confidence])).toEqual([["nur Text", null], ["Ok", null]]);
  expect([last.frames, last.topics, last.outcome]).toEqual([["eins"], [], "done"]);
  const raw = await analyze(setup({ analyze_narratives: { raw_analysis: "Ich denke …", parse_error: true } }).service);
  expect(raw.last).toMatchObject({ outcome: "failed", raw: "Ich denke …" });
});
test("Modell nicht erreichbar: Fehler statt leerem Ergebnis", async () => {
  for (const raw_analysis of ["", "[LLM-Fehler: Connection refused]"]) {
    const { last } = await analyze(setup({ analyze_narratives: { raw_analysis, parse_error: true } }).service);
    expect(last).toMatchObject({ outcome: "failed", raw: "" });
    expect(last.error).toContain("Modell");
  }
});
test("Anhalten beendet den Prozess und behält das Gefundene", async () => {
  const stop = new AbortController();
  const { service, open } = setup({ analyze_narratives: { narratives: [{ label: "A", confidence: 0.9 }] }, generate_counter_narrative: () => { stop.abort(); return new Promise(() => undefined); } });
  const { last } = await analyze(service, true, stop.signal);
  expect(last).toMatchObject({ running: false, outcome: "stopped", error: "" });
  expect(last.narratives[0]!.label).toBe("A");
  expect(open()).toBe(0);
});
```

In derselben Datei zwei weitere Tests:
```text
„clone startet einen eigenen Prozess, und close des Originals beendet beide“
    echter McpClient mit einem kleinen Bun-Skript als stdio-Server (process.execPath, Skript im tempDir), das seine Prozessnummer liefert:
    zwei verschiedene Nummern; nach close() des Originals wirft call() bei beiden
„startet anti-ki nicht, steht der Grund da“
    connect() setzt error „spawn python ENOENT“: reason "other", Meldung „anti-ki startet nicht: spawn python ENOENT“
```

**Schritt 2.** Umsetzen:
- Grenzen der Zahlen: `limit` 1 bis 200, `hours` 1 bis 168 (Standard 1), `size` 2 bis 20 (Standard 3). Ungültiges ergibt den Standard: Graph 20, Themen 200, Artikel 50, Suche 20.
- Gleichzeitige erste Abfragen teilen sich den startenden Prozess. Scheitert ein Aufruf am Prozess, wird er verworfen.
- Eine Analyse startet immer eine eigene Kopie und schließt sie in jedem Fall. Gegennarrative wie bisher höchstens drei, nur mit `confidence` über 0,5, mit `use_archive: true`. Scheitert eines, bleiben die anderen, `outcome` ist `done`, `error` nennt es.
- „database“ erkennst du an `ServiceUnavailable`. Gründe in Worten: „anti-ki ist nicht eingerichtet.“, „anti-ki ist zu alt für diesen Bereich.“, „Die Datenbank läuft nicht.“

**Schritt 3.** Prüfen und committen:
```bash
git add proletariallm/test/ui/anti-ki.test.ts proletariallm/src/client/web proletariallm/src/runtime/mcp
git commit -m "feat(ui): Verbindung zu anti-ki mit eigenem Prozess je Analyse"
```

---

# T04 – Vermittler, Server und Programm

**Dateien:** `src/client/web/state.ts`, `hub.ts`, `server.ts`, `index.ts`, `src/client/desktop/app.ts`

**Liefert:**
```text
UiState.analysis: UiAnalysis | null
UiEvent         { type: "analysis"; analysis: UiAnalysis }
ClientMessage   { type: "analyze"; text: string; counter: boolean } | { type: "start_database" }
HubDeps         antiKi: Pick<AntiKi, "read" | "analyze">; startDatabase(): Promise<void>
UiBackend       antiKi(view: string, params: URLSearchParams): Promise<unknown>      auch in FolderSwitch durchreichen
GET /api/anti-ki/<view>?…      200 mit JSON, sonst 503 mit { reason, message }; unbekannter Bereich 404
```

**Schritt 1.** Neue Datei `test/ui/analysis-hub.test.ts`. Der Aufbau folgt `setup` aus `hub.test.ts`, mit `antiKi.analyze` als steuerbarer Attrappe. Tests mit genau diesen Namen und Aussagen:
```text
„während einer Analyse startet weder Auftrag noch Plan noch Sitzungswechsel“
    send, start_plan, new_session werfen „Eine Analyse läuft noch.“; hub.busy ist true
„während der Agent arbeitet, startet keine Analyse“          wirft „Der Agent arbeitet noch.“
„stop hält die Analyse an“                                   das übergebene signal ist aborted, danach hub.busy false
„wer neu lädt, sieht den Stand; ein Sitzungswechsel behält das Ergebnis“
    snapshot().analysis gleicht dem letzten Ereignis, auch nach new_session
„zu kurzer und zu langer Text werden abgelehnt“               19 und 8001 Zeichen werfen, analyze wird nicht aufgerufen
„wirft analyze unerwartet, bleibt nichts als laufend stehen“   outcome "failed", hub.busy false
```
In `server.test.ts` ergänzen: ohne Schlüssel gibt `/api/anti-ki/graph` 401; ein `AntiKiError("database")` wird 503 mit `reason: "database"`; `/api/anti-ki/__proto__` und `/api/anti-ki/unsinn` geben 404.

**Schritt 2.** Umsetzen:
- `createUiHub` sucht in `runtime.mcpClients` den Client `anti-ki` und übergibt `() => client.clone()`, sonst nichts.
- `startDatabase` startet genau `docker` mit `["desktop", "start"]` über `runProcess`, ohne Eingaben von außen, Zeitgrenze 90 s. Fehlt Docker: „Docker Desktop ist nicht installiert oder nicht im Pfad.“
- `stop` gilt für das, was gerade läuft. Beim Schließen des Programms greift damit der vorhandene Ablauf in `FolderSwitch.close`.

**Schritt 3.** Prüfen und committen:
```bash
git add proletariallm/test/ui proletariallm/src/client
git commit -m "feat(ui): Analyse im gemeinsamen Zustand, Abfragen über den Server"
```

---

# T05 – Bereich „Analyse“: Text prüfen, Themen, Cluster, Quellen

**Dateien:** `src/client/web/ui/Analysis.tsx` (Rahmen, Textprüfung), `src/client/web/ui/Archive.tsx` (Themen, Cluster, Quellen), `labels.ts`, `Sidebar.tsx`, `App.tsx`, `Icon.tsx`, `styles.css`

**Liefert:**
```text
Analysis({ state, send, online })                        Rahmen mit fünf Reitern
TextCheck({ analysis, blocked, send })                   blocked: Grund als Text oder undefined
TopicList({ topics, selected, onSelect }), ArticleList({ articles }), ClusterList({ clusters }), SourceList({ sources })
Problem({ reason, message, onStart })                    Hinweis statt leerer Liste
labels.ts: certainty(value: number | null): string      ab 0.8 „sicher“, ab 0.5 „eher sicher“, darunter „unsicher“, null „ohne Angabe“
labels.ts: safeUrl(url: string): string | undefined      nur http und https
```

**Schritt 1.** Neue Datei `test/ui/analysis.test.tsx`:
```tsx
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { UiAnalysis } from "@/client/web/state";
import { TextCheck } from "@/client/web/ui/Analysis";
import { ArticleList, ClusterList, Problem } from "@/client/web/ui/Archive";
import { certainty, safeUrl } from "@/client/web/ui/labels";
import { Sidebar } from "@/client/web/ui/Sidebar";

const none = () => undefined;
const DONE: UiAnalysis = {
  text: "Text", running: false, startedAt: 0, phase: null, outcome: "done", error: "", raw: "", frames: ["Wir gegen die"], topics: [], redFlags: ["Dringlichkeit"], sentiment: "negativ",
  narratives: [{ label: "Nahverkehr", confidence: 0.9, evidence: "auf ganzer Linie", counter: { text: "Gegenrede", facts: ["Fakt"], claimed: ["https://erfunden.example"], archive: [{ text: "Artikel", url: "https://echt.example/a", source: "nd", timestamp: null }] } }]
};
const check = (analysis: UiAnalysis | null, blocked?: string) => renderToStaticMarkup(<TextCheck analysis={analysis} blocked={blocked} send={none} />);

test("Ergebnis: Narrativ, Beleg, Warnzeichen und Sicherheit in Worten", () => {
  const page = check(DONE);
  for (const text of ["Nahverkehr", "auf ganzer Linie", "Dringlichkeit", "Modell ist sich sicher", "Gegenrede"]) expect(page).toContain(text);
  expect(page).not.toContain("0.9");
});
test("Modellquellen sind ungeprüft und kein Link, Archivartikel sind verlinkt", () => {
  const page = check(DONE);
  expect(page).toContain("Vom Modell genannt, ungeprüft");
  expect(page).not.toContain('href="https://erfunden.example');
  expect(page).toMatch(/<a[^>]*href="https:\/\/echt\.example\/a"[^>]*rel="noreferrer"/);
});
test("laufend, angehalten, gescheitert und gesperrt", () => {
  expect(check({ ...DONE, running: true, outcome: null, phase: "gegennarrative" })).toContain("Anhalten");
  expect(check({ ...DONE, outcome: "stopped" })).toContain("Angehalten");
  expect(check({ ...DONE, narratives: [], outcome: "failed", error: "Das Modell antwortet nicht.", raw: "Roh" })).toMatch(/Das Modell antwortet nicht\.[\s\S]*Roh/);
  expect(check(null, "Der Agent arbeitet noch.")).toMatch(/Der Agent arbeitet noch\./);
  expect(check({ ...DONE, narratives: [] })).toContain("Keine Narrative gefunden");
});
test("fremde Inhalte bleiben Text", () => {
  const page = renderToStaticMarkup(<ArticleList articles={[{ text: "<img src=x>", url: "javascript:alert(1)", source: "x", timestamp: "2026-12-19T10:00:00Z" }]} />);
  expect(page).toContain("&lt;img");
  expect(page).not.toContain("javascript:");
  expect([safeUrl("https://a.de"), safeUrl("JavaScript:1"), safeUrl(""), safeUrl("//a.de")]).toEqual(["https://a.de", undefined, undefined, undefined]);
});
test("Cluster behaupten keine Absprache", () => {
  const page = renderToStaticMarkup(<ClusterList clusters={[{ narrative: "Verkehr", cluster_size: 6, sample_accounts: ["nachrichten:taz"] }]} />);
  for (const text of ["Verkehr", "6 Medien", "taz", "kein Beleg für Absprachen"]) expect(page).toContain(text);
  expect(page).not.toContain("nachrichten:");
});
test("Datenbank aus: Erklärung und Startknopf, sonst nur Erklärung", () => {
  expect(renderToStaticMarkup(<Problem reason="database" message="Die Datenbank läuft nicht." onStart={none} />)).toContain("Datenbank starten");
  expect(renderToStaticMarkup(<Problem reason="missing" message="anti-ki ist nicht eingerichtet." onStart={none} />)).not.toContain("Datenbank starten");
});
test("Sicherheit in Worten, Bereich in der Navigation", () => {
  expect([certainty(0.8), certainty(0.5), certainty(0.2), certainty(null)]).toEqual(["sicher", "eher sicher", "unsicher", "ohne Angabe"]);
  const nav = renderToStaticMarkup(<Sidebar view="analysis" current="" sessions={[]} running={false} onView={none} send={none} />);
  expect(nav.indexOf("Pläne")).toBeLessThan(nav.indexOf("Analyse"));
  expect(nav.indexOf("Analyse")).toBeLessThan(nav.indexOf("Einstellungen"));
});
```

**Schritt 2.** Umsetzen:
- Reiter mit `role="tablist"`, Pfeiltasten und `aria-selected`. `View` um `"analysis"` erweitern, Symbol `analysis`, Eintrag „Analyse“ in der Suche.
- Der eingegebene Text bleibt beim Wechsel des Bereichs erhalten. „Prüfen“ ist unter 20 und über 8000 Zeichen gesperrt, der Grund steht daneben. Laufend: Phase, vergangene Sekunden, „Anhalten“.
- Themen und Netzwerk sagen dazu: „Nur Artikel mit Thema. Sport, Wetter und Ähnliches sind nicht zugeordnet.“
- Themen: Suchfeld filtert die geladene Liste sofort, rechts Artikel und Medien als Zahl. Auswahl zeigt die Artikel des Themas.
- Cluster: Zeitfenster 1, 6 oder 24 Stunden, mindestens 2, 3 oder 5 Medien.
- Quellen: Liste mit Artikelzahl und Zeitraum, darüber ein Suchfeld über alle Artikel. Die Suche startet mit Enter, sie dauert 2 bis 4 s. Überschrift der Treffer: „Ähnlichste Artikel“, denn es gibt immer Treffer.
- Nach „Datenbank starten“ alle 3 s neu fragen, höchstens 90 s, dann sagen, dass es nicht geklappt hat. Antworten eines verlassenen Reiters verwerfen.
- Die Warnung beim Schließen des Fensters gilt auch während einer Analyse.

**Schritt 3.** Prüfen und committen:
```bash
git add proletariallm/test/ui/analysis.test.tsx proletariallm/src/client/web/ui
git commit -m "feat(ui): Bereich Analyse"
```

---

# T06 – Netzwerk als Graph

**Dateien:** `src/client/web/ui/graph.ts` (Anordnung, rein), `src/client/web/ui/Network.tsx`, `Analysis.tsx`, `styles.css`

**Liefert:**
```text
GraphData = { media: Array<{ id; name; posts }>; topics: Array<{ id; label; posts; media }>; edges: Array<{ medium; topic; posts }>; total_topics: number }
layout(data: GraphData, width: number): { height: number; media: Placed[]; topics: Placed[]; edges: Array<{ medium; topic; posts; path: string; width: number }> }      Placed = { id: string; x: number; y: number }
Network({ data, selected, onSelect(id: string | null), onTopic(id: string) })
```

**Warum zwei Spalten:** Medien links, Themen rechts, Linien dazwischen. Ein frei schwebendes Netz mit 147 Verbindungen wäre ein Knäuel, sähe jedes Mal anders aus und ließe sich nicht mit der Tastatur bedienen.

**Schritt 1.** Neue Datei `test/ui/network.test.tsx`:
```tsx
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
```

**Schritt 2.** Umsetzen. Die Linien sind SVG mit `aria-hidden`, die Namen echte Knöpfe darüber. Linien grau, ausgewählte in der Akzentfarbe. Auswahl zeigt darunter die Verbindungen als Liste, bei Themen mit Knopf „Artikel ansehen“ (öffnet „Themen“). Auswahl der Menge: 20, 40 oder alle Themen. Unter 720 px entfallen die Linien, dann bleiben Knöpfe und Liste. Escape hebt die Auswahl auf.

**Schritt 3.** Prüfen und committen:
```bash
git add proletariallm/test/ui/network.test.tsx proletariallm/src/client/web/ui
git commit -m "feat(ui): Netzwerk als Graph"
```

---

# T07 – Anleitung und Programm

**Schritt 1.** `proletariallm/README.md`: neuer Abschnitt „Analyse mit anti-ki“ mit Voraussetzungen (anti-ki als MCP-Server `anti-ki` eingetragen, Beispiel ohne Zugangsdaten, Docker für Neo4j), was ohne Datenbank geht, und dem Befehl zum Einlesen neuer Artikel. Im Entwurf den Satz zur HTTP-API um die Entscheidung für MCP ergänzen.

**Schritt 2.** `bun run --cwd proletariallm build:exe`, dann den Bereich in der exe öffnen. Erwartet: Es blitzt kein Konsolenfenster auf, und nach dem Schließen läuft kein `mcp_server.server` mehr.

**Schritt 3.** Prüfen und committen:
```bash
git add proletariallm/README.md docs/superpowers/specs/2026-12-26-oberflaeche-design.md
git commit -m "docs: Analyse mit anti-ki"
```

---

## Abnahme (macht Claude)
1. Volle Suite in beiden Repos. In `proletaria-llm` sind nur die fünf bekannten Windows-Fehler erlaubt.
2. Mit echtem Modell und echten Daten: kurzen Text und einen mit fast 8000 Zeichen prüfen, mit Gegennarrativen, mitten in der Analyse neu laden, in beiden Phasen anhalten. Danach darf kein anti-ki-Prozess der Analyse übrig sein.
3. Docker aus: „Text prüfen“ und „Quellen“ gehen, die anderen erklären sich, der Startknopf bringt die Daten.
4. Zahlen gegen Neo4j und Chroma vergleichen (11 Medien, 56 Themen, 215 Artikel mit Thema, 288 insgesamt).
5. Hell und dunkel, 1440, 1000 und 400 px, einmal nur mit Tastatur.
6. Unabhängige Durchsicht beider Branches, ein Korrekturdurchgang.
