import type { UiAnalysis, UiArticle, UiCounter, UiNarrative } from "./state";

type Args = Record<string, unknown>;

export interface AntiKiClient {
  tools: Array<{ name: string }>;
  error?: string;
  /** false, wenn der Prozess nicht mehr läuft */
  readonly alive?: boolean;
  connect(): Promise<void>;
  call(tool: string, args: Args): Promise<{ content?: Array<{ type: string; text?: string }>; isError?: boolean }>;
  close(): void;
}

export type AntiKiReason = "missing" | "outdated" | "database" | "other";
export class AntiKiError extends Error {
  constructor(readonly reason: AntiKiReason, message: string) { super(message); }
}

/** Zahl aus der Adresse, sonst der Standard; außerhalb der Grenzen die nächste erlaubte */
function int(params: URLSearchParams, name: string, fallback: number, min: number, max: number): number {
  const value = Number.parseInt(params.get(name) ?? "", 10);
  return Number.isNaN(value) ? fallback : Math.min(max, Math.max(min, value));
}
const limit = (params: URLSearchParams, fallback: number) => int(params, "limit", fallback, 1, 200);

const VIEWS = {
  topics: { tool: "network_narratives", args: (p: URLSearchParams): Args => ({ search: p.get("search") ?? "", limit: limit(p, 200) }) },
  posts: { tool: "network_posts", args: (p: URLSearchParams): Args => ({ narrative_id: p.get("id") ?? "", limit: limit(p, 50) }) },
  graph: { tool: "network_graph", args: (p: URLSearchParams): Args => ({ limit: limit(p, 20) }) },
  clusters: { tool: "network_coordination", args: (p: URLSearchParams): Args => ({ time_window_hours: int(p, "hours", 1, 1, 168), min_cluster_size: int(p, "size", 3, 2, 20) }) },
  sources: { tool: "sources", args: (): Args => ({}) },
  search: { tool: "rag_search", args: (p: URLSearchParams): Args => ({ query: p.get("query") ?? "", limit: limit(p, 20) }) }
};
export type AntiKiView = keyof typeof VIEWS;
export const isAntiKiView = (view: string): view is AntiKiView => Object.hasOwn(VIEWS, view);

const MAX_COUNTERS = 3;
const MIN_CONFIDENCE = 0.5;
const READER_IDLE_MS = 30_000;

const UNREADABLE = "Die Antwort des Modells ließ sich nicht auswerten.";

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const record = (value: unknown): Args => (value && typeof value === "object" && !Array.isArray(value) ? (value as Args) : {});
const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
/** Das Modell liefert statt einer Liste auch mal einen einzelnen Text; alles andere fällt weg */
const texts = (value: unknown): string[] => (Array.isArray(value) ? value : [value]).map(text).filter(Boolean);

function narrative(value: unknown): UiNarrative[] {
  if (typeof value === "string") return value.trim() ? [{ label: value.trim(), confidence: null, evidence: "", counter: null }] : [];
  const { label, confidence, evidence } = record(value);
  if (!text(label)) return [];
  return [{ label: text(label), confidence: typeof confidence === "number" && confidence >= 0 && confidence <= 1 ? confidence : null, evidence: texts(evidence).join(" "), counter: null }];
}
function article(value: unknown): UiArticle {
  const a = record(value);
  return { text: text(a.text), url: text(a.url), source: text(a.source), timestamp: text(a.timestamp) || null };
}
function counterOf(value: Args): UiCounter {
  return { text: text(value.counter_narrative), facts: texts(value.key_facts), claimed: texts(value.sources), archive: Array.isArray(value.archive) ? value.archive.map(article) : [] };
}
/** anti-ki meldet Ausfälle des Modells als Text der Antwort */
const modelFailure = (raw: string) => (raw === "" ? "Das Modell antwortet nicht." : raw.startsWith("[LLM-Fehler") ? `Das Modell ist nicht erreichbar: ${raw.slice(1, -1)}` : undefined);

/** Verbindung zu anti-ki, getrennt vom Agenten: ein Prozess für Abfragen, je Analyse ein eigener. */
export class AntiKi {
  private reader?: Promise<AntiKiClient>;
  private reading = 0;
  private idle?: ReturnType<typeof setTimeout>;

  constructor(private readonly create?: () => AntiKiClient, private readonly idleMs = READER_IDLE_MS) {}

  async read(view: AntiKiView, params: URLSearchParams): Promise<unknown> {
    const { tool, args } = VIEWS[view];
    clearTimeout(this.idle);
    this.reading += 1;
    let reader = this.reader ??= this.open();
    let client: AntiKiClient | undefined;
    try {
      if ((await reader).alive === false) {
        // Im Leerlauf gestorben; eine gleichzeitige Abfrage kann ihn schon ersetzt haben
        if (this.reader === reader) this.reader = undefined;
        reader = this.reader ??= this.open();
      }
      client = await reader;
      return await this.call(client, tool, args(params));
    } catch (error) {
      // Eine Antwort mit Fehler ist in Ordnung, ein toter Prozess nicht
      if (!(error instanceof AntiKiError) || !client) {
        client?.close();
        if (this.reader === reader) this.reader = undefined;
      }
      throw error instanceof AntiKiError ? error : new AntiKiError("other", message(error));
    } finally {
      this.reading -= 1;
      if (this.reading === 0) this.rest();
    }
  }

  /** Beendet den Leseprozess nach einer Pause: Chroma sieht neu eingelesene Artikel erst in einem neuen. */
  private rest(): void {
    this.idle = setTimeout(() => {
      const reader = this.reader;
      this.reader = undefined;
      reader?.then((client) => client.close(), () => undefined);
    }, this.idleMs);
    this.idle.unref?.();
  }

  async analyze(input: string, counter: boolean, signal: AbortSignal, onChange: (analysis: UiAnalysis) => void): Promise<void> {
    let state: UiAnalysis = { text: input, running: true, startedAt: Date.now(), phase: "narrative", outcome: null, error: "", raw: "", narratives: [], frames: [], topics: [], redFlags: [], sentiment: "" };
    const update = (change: Partial<UiAnalysis>) => onChange((state = { ...state, ...change }));
    const end = (outcome: UiAnalysis["outcome"], change: Partial<UiAnalysis> = {}) => update({ running: false, phase: null, outcome, ...change });
    let client: AntiKiClient | undefined;
    const stop = () => { client?.close(); client = undefined; };
    signal.addEventListener("abort", stop);
    update({});
    try {
      client = await this.open((opened) => { client = opened; });
      signal.throwIfAborted();
      const found = await this.call(client, "analyze_narratives", { text: input });
      if (found.parse_error) {
        const raw = text(found.raw_analysis);
        const failure = modelFailure(raw);
        return end("failed", failure ? { error: failure } : { error: UNREADABLE, raw });
      }
      if (!Array.isArray(found.narratives)) return end("failed", { error: UNREADABLE, raw: JSON.stringify(found, null, 2) });
      update({
        narratives: found.narratives.flatMap(narrative),
        frames: texts(found.frames), topics: texts(found.topics), redFlags: texts(found.red_flags), sentiment: text(found.sentiment)
      });
      if (counter) await this.counters(client, () => state, update, signal);
      signal.throwIfAborted();
      end("done");
    } catch (error) {
      if (signal.aborted) end("stopped");
      else end("failed", { error: message(error) });
    } finally {
      signal.removeEventListener("abort", stop);
      stop();
    }
  }

  private async counters(client: AntiKiClient, state: () => UiAnalysis, update: (change: Partial<UiAnalysis>) => void, signal: AbortSignal): Promise<void> {
    // Ohne brauchbare Angabe zählt der Wunsch des Nutzers, nur ausdrücklich Unsicheres fällt weg
    const chosen = [...state().narratives.entries()].filter(([, n]) => n.confidence === null || n.confidence > MIN_CONFIDENCE).slice(0, MAX_COUNTERS);
    if (chosen.length) update({ phase: "gegennarrative" });
    for (const [index, { label, confidence, evidence }] of chosen) {
      let counter: UiCounter | null = null;
      let failure: string | undefined;
      try {
        const answer = await this.call(client, "generate_counter_narrative", { narrative: { label, confidence, evidence }, use_archive: true });
        counter = counterOf(answer);
        failure = modelFailure(counter.text) ?? (answer.parse_error ? UNREADABLE : undefined);
      } catch (error) {
        if (signal.aborted) throw error;
        failure = message(error);
      }
      if (failure) update({ error: [state().error, `Kein Gegennarrativ zu „${label}“: ${failure}`].filter(Boolean).join("\n") });
      else update({ narratives: state().narratives.map((n, i) => (i === index ? { ...n, counter } : n)) });
    }
  }

  /** `early` bekommt den Prozess schon beim Start, damit Anhalten auch dann greift */
  private async open(early?: (client: AntiKiClient) => void): Promise<AntiKiClient> {
    if (!this.create) throw new AntiKiError("missing", "anti-ki ist nicht eingerichtet.");
    const client = this.create();
    early?.(client);
    await client.connect();
    if (client.error) { client.close(); throw new AntiKiError("other", `anti-ki startet nicht: ${client.error}`); }
    return client;
  }

  private async call(client: AntiKiClient, tool: string, args: Args): Promise<Args> {
    if (!client.tools.some((t) => t.name === tool)) throw new AntiKiError("outdated", "anti-ki ist zu alt für diesen Bereich.");
    const result = await client.call(tool, args);
    const content = (result.content ?? []).map((c) => c.text ?? "").join("");
    if (result.isError) throw new AntiKiError("other", content || "anti-ki meldet einen Fehler ohne Angabe.");
    let answer: Args;
    try { answer = record(JSON.parse(content)); }
    catch { throw new AntiKiError("other", "Die Antwort von anti-ki ist unlesbar."); }
    if (typeof answer.error === "string") {
      throw /^(Service|Database)Unavailable/.test(answer.error) ? new AntiKiError("database", "Die Datenbank läuft nicht.") : new AntiKiError("other", answer.error);
    }
    return answer;
  }
}
