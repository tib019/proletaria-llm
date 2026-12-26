import { useEffect, useRef, useState, type ReactNode } from "react";
import type { ClientMessage, UiArticle, UiState } from "../state";
import { formatDate, safeUrl } from "./labels";

export interface Topic { narrative_id: string; label: string; posts: number; accounts: number }
export interface Cluster { narrative: string; cluster_size: number; sample_accounts: string[] }
export interface Source { source: string; articles: number; first: string | null; last: string | null }
interface Failure { reason: string; message: string }

/** Neo4j von anti-ki: nur auf Klick starten, dann warten, bis Abfragen durchkommen */
export interface Database { attempt: number; refresh: number; problem: string; start(): void; done(problem?: string): void }
const DATABASE_WAIT_MS = 90_000;
const RETRY_MS = 3000;

/** Was die Antwort einer Abfrage für das Warten auf die Datenbank bedeutet; `attempt` 0 heißt: Es wird nicht gewartet. */
export function databaseStep(attempt: number, query: string, result: { attempt: number; failure?: { reason: string } }): "retry" | "done" | "none" {
  if (!attempt) return "none";
  if (result.failure?.reason === "database") return "retry";
  // Quellen und Suche gehen ohne Neo4j, und vor dem Start Geladenes sagt nichts
  return result.attempt === attempt && !/^(sources|search)\b/.test(query) ? "done" : "none";
}

export function useDatabase(state: UiState, send: (message: ClientMessage) => void, refresh: number): Database {
  const [asked, setAsked] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [problem, setProblem] = useState("");
  // Der Server meldet einen gescheiterten Start als Hinweis im Verlauf
  const refusal = asked === null ? undefined : state.items.slice(asked).find((i) => i.kind === "notice" && i.level === "error");
  const refused = refusal?.kind === "notice" ? refusal.text : "";
  useEffect(() => { if (refused) { setProblem(refused); setAsked(null); } }, [refused]);
  useEffect(() => {
    if (asked === null) return;
    const timer = setTimeout(() => { setProblem("Die Datenbank ist nach 90 Sekunden noch nicht erreichbar. Läuft in Docker der Container antiki-neo4j?"); setAsked(null); }, DATABASE_WAIT_MS);
    return () => clearTimeout(timer);
  }, [asked]);
  return {
    attempt: asked === null ? 0 : attempt, refresh, problem,
    start() { setAttempt((n) => n + 1); setProblem(""); setAsked(state.items.length); send({ type: "start_database" }); },
    done() { setAsked(null); setProblem(""); }
  };
}

const HELP: Record<string, string> = {
  missing: "Trage den MCP-Server „anti-ki“ in deine Einstellungen ein. Wie das geht, steht in der README unter „Analyse mit anti-ki“.",
  outdated: "Hol dir im Ordner von anti-ki den neuesten Stand und starte ProletariaLLM neu.",
  database: "Themen, Netzwerk und Cluster liegen in Neo4j, das in Docker läuft. „Text prüfen“ und „Quellen“ gehen auch ohne."
};

export function Problem({ reason, message, starting = false, onStart }: { reason: string; message: string; starting?: boolean; onStart: () => void }) {
  return (
    <div className="problem" role="status">
      <p>{message}</p>
      {HELP[reason] && <p className="hint">{HELP[reason]}</p>}
      {reason === "database" && <button disabled={starting} onClick={onStart}>{starting ? "Datenbank startet …" : "Datenbank starten"}</button>}
    </div>
  );
}

/** Lädt eine Abfrage und zeigt statt einer leeren Liste, woran es liegt. */
export function Loaded<T>({ query, database, children }: { query: string; database: Database; children: (data: T) => ReactNode }) {
  const [result, setResult] = useState<{ query: string; attempt: number; data?: T; failure?: Failure } | null>(null);
  const [round, setRound] = useState(0);
  const { attempt, refresh, done } = database;
  const latest = useRef(done);
  latest.current = done;
  const during = useRef(attempt);
  during.current = attempt;

  useEffect(() => {
    let current = true;
    const attempt = during.current;
    void fetch(`/api/anti-ki/${query}`)
      .then(async (r) => (r.ok ? { data: (await r.json()) as T } : { failure: r.status === 503 ? ((await r.json()) as Failure) : { reason: "other", message: await r.text() } }))
      .catch(() => ({ failure: { reason: "other", message: "Keine Verbindung zu ProletariaLLM." } }))
      .then((next) => { if (current) setResult({ query, attempt, ...next }); });
    return () => { current = false; };
  }, [query, round, refresh]);

  const shown = result?.query === query ? result : null;
  useEffect(() => {
    const step = shown ? databaseStep(attempt, query, shown) : "none";
    if (step === "done") latest.current();
    if (step !== "retry") return;
    // Erst nach der Antwort neu fragen: Ein Versuch ohne Datenbank dauert selbst mehrere Sekunden
    const timer = setTimeout(() => setRound((n) => n + 1), RETRY_MS);
    return () => clearTimeout(timer);
  }, [attempt, query, shown]);

  if (!shown) return <p className="hint" role="status">Lädt …</p>;
  if (shown.failure) {
    return (
      <>
        <Problem {...shown.failure} starting={attempt > 0} onStart={database.start} />
        {database.problem && <p className="error" role="alert">{database.problem}</p>}
        {shown.failure.reason !== "database" && <button className="again" onClick={() => setRound((n) => n + 1)}>Noch einmal versuchen</button>}
      </>
    );
  }
  return <>{children(shown.data as T)}</>;
}

export function ArticleList({ articles }: { articles: UiArticle[] }) {
  if (articles.length === 0) return <p className="hint">Keine Artikel.</p>;
  return (
    <ul className="articles">
      {articles.map((a, i) => {
        const url = safeUrl(a.url);
        return (
          <li key={i}>
            <p>{a.text}</p>
            <small>{[a.source, a.timestamp ? formatDate(a.timestamp) : ""].filter(Boolean).join(" · ")}{url && <a href={url} target="_blank" rel="noreferrer">Artikel öffnen</a>}</small>
          </li>
        );
      })}
    </ul>
  );
}

export const TOPIC_NOTE = "Nur Artikel mit Thema. Sport, Wetter und Ähnliches sind nicht zugeordnet.";

export function TopicList({ topics, selected, onSelect }: { topics: Topic[]; selected: string; onSelect: (id: string) => void }) {
  if (topics.length === 0) return <p className="hint">Kein Thema passt dazu.</p>;
  return (
    <div className="plan-list topics">
      {topics.map((t) => (
        <button key={t.narrative_id} aria-current={t.narrative_id === selected ? "true" : undefined} onClick={() => onSelect(t.narrative_id)}>
          <span className="name">{t.label}</span>
          <span className="value">{count(t.posts, "Artikel", "Artikel")} · {count(t.accounts, "Medium", "Medien")}</span>
        </button>
      ))}
    </div>
  );
}

export function Topics({ database, selected, onSelect }: { database: Database; selected: string; onSelect: (id: string) => void }) {
  const [filter, setFilter] = useState("");
  return (
    <Loaded<{ narratives: Topic[] }> query="topics" database={database}>
      {({ narratives }) => {
        const wanted = filter.trim().toLowerCase();
        const topic = narratives.find((t) => t.narrative_id === selected);
        return (
          <>
            <input type="search" aria-label="Themen filtern" placeholder="Themen filtern" value={filter} onChange={(e) => setFilter(e.target.value)} />
            <TopicList topics={narratives.filter((t) => t.label.toLowerCase().includes(wanted))} selected={selected} onSelect={onSelect} />
            <p className="hint">{TOPIC_NOTE}</p>
            {topic && (
              <section aria-live="polite">
                <h2>{topic.label}</h2>
                <Loaded<{ posts: UiArticle[] }> query={`posts?limit=200&id=${encodeURIComponent(topic.narrative_id)}`} database={database}>{({ posts }) => <ArticleList articles={posts} />}</Loaded>
              </section>
            )}
          </>
        );
      }}
    </Loaded>
  );
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function ClusterList({ clusters }: { clusters: Cluster[] }) {
  return (
    <>
      <p className="hint">Diese Medien haben im gewählten Zeitraum über dasselbe Thema berichtet. Das ist kein Beleg für Absprachen.</p>
      {clusters.length === 0 ? <p className="hint">Keine Themen mit so vielen Medien in diesem Zeitraum.</p> : (
        <ul className="figures">
          {clusters.map((c) => {
            const names = c.sample_accounts.map((a) => a.slice(a.indexOf(":") + 1));
            const more = c.cluster_size - names.length;
            return (
              <li key={c.narrative}>
                <span className="name">{c.narrative}<small>{names.join(", ")}{more > 0 && ` und ${more} weitere`}</small></span>
                <span className="value">{count(c.cluster_size, "Medium", "Medien")}</span>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

export function Clusters({ database }: { database: Database }) {
  const [hours, setHours] = useState("1");
  const [size, setSize] = useState("3");
  return (
    <>
      <h2>Zeitnah zum selben Thema</h2>
      <div className="filters">
        <label>Innerhalb von <select value={hours} onChange={(e) => setHours(e.target.value)}><option value="1">1 Stunde</option><option value="6">6 Stunden</option><option value="24">24 Stunden</option></select></label>
        <label>mindestens <select value={size} onChange={(e) => setSize(e.target.value)}>{["2", "3", "5"].map((n) => <option key={n} value={n}>{n} Medien</option>)}</select></label>
      </div>
      <Loaded<{ clusters: Cluster[] }> query={`clusters?hours=${hours}&size=${size}`} database={database}>{({ clusters }) => <ClusterList clusters={clusters} />}</Loaded>
    </>
  );
}

export function SourceList({ sources, total }: { sources: Source[]; total: number }) {
  if (sources.length === 0) return <p className="hint">Das Archiv ist leer. Neue Artikel liest anti-ki mit <code>ingest --rss --graph</code> ein.</p>;
  return (
    <>
      <ul className="figures">
        {sources.map((s) => (
          <li key={s.source}>
            <span className="name">{s.source}{s.first && s.last && <small>{formatDate(s.first)} bis {formatDate(s.last)}</small>}</span>
            <span className="value">{s.articles} Artikel</span>
          </li>
        ))}
      </ul>
      <p className="hint">Zusammen {total} Artikel. Gespeichert sind Überschrift und Anreißer, nicht der ganze Text.</p>
    </>
  );
}

export function Sources({ database }: { database: Database }) {
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  return (
    <>
      <form className="search" role="search" onSubmit={(e) => { e.preventDefault(); setQuery(text.trim()); }}>
        <input type="search" aria-label="Artikel suchen" placeholder="Artikel zu einem Stichwort oder einer Frage" value={text} onChange={(e) => { setText(e.target.value); if (!e.target.value) setQuery(""); }} />
        <button disabled={!text.trim()}>Suchen</button>
      </form>
      {query && (
        <section aria-live="polite">
          <h2>Ähnlichste Artikel zu „{query}“</h2>
          <Loaded<{ articles: UiArticle[] }> query={`search?query=${encodeURIComponent(query)}`} database={database}>{({ articles }) => <ArticleList articles={articles} />}</Loaded>
        </section>
      )}
      <section>
        <h2>Alle Quellen</h2>
        <Loaded<{ sources: Source[]; total: number }> query="sources" database={database}>{({ sources, total }) => <SourceList sources={sources} total={total} />}</Loaded>
      </section>
    </>
  );
}
