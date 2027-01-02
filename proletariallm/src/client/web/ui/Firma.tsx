import { useEffect, useRef, useState } from "react";
import type { AgentView, FirmaView, Proposal } from "@/core/firma/firma";
import { OPEN_PROJECT, type Room } from "@/core/firma/plan";
import type { Job } from "@/core/firma/queue";
import type { NewAgent, RecordSummary } from "@/core/firma/staff";
import type { FirmaMessage, FirmaState } from "../firma-state";
import type { UiJob } from "../state";
import { NewerPlan, progressLabel, RoomPlans, useNewerPlan } from "./FirmaPlan";
import { SharedTasks } from "./FirmaShared";
import { JobDetail } from "./Jobs";
import { ORDER_STATUS_LABELS } from "./labels";
import { folderName } from "./Sessions";

type Send = (message: FirmaMessage) => void;
/** Bei einem Plan steht der Fortschritt davor. */
const statusLabel = (job: Job) => [progressLabel(job), ORDER_STATUS_LABELS[job.status]].filter(Boolean).join(" · ");
const WORKING: ReadonlyArray<Job["status"]> = ["arbeitet", "prueft", "braucht_dich"];
const EXAMPLE = "Richte mir eine Coding-Agentur ein. Ein Raum für Stuur mit zwei Entwicklern und einem Tester, dazu ein Besprechungsraum.";
const FIRE = "entlassen";

/** Läuft schon etwas, auch wenn es noch keinen Verlauf gibt? */
export const hasActiveOrder = (state: FirmaState | null): boolean => state?.view.auftraege.some((job) => WORKING.includes(job.status)) ?? false;

/** Ändert sich nur, wenn der Diff neu geholt werden muss; leer: es gibt keinen. */
export const diffKey = ({ id, status, runde, workspace }: Job): string => (WORKING.includes(status) || !workspace ? "" : JSON.stringify([id, status, runde, workspace.path]));

/** Ein abgelehnter Text kommt einmal in sein Feld zurück, wenn es leer ist. */
function useReturned(returned: string | undefined, onRestored: () => void) {
  const [text, setText] = useState(returned ?? "");
  useEffect(() => { if (returned) { setText((old) => old || returned); onRestored(); } }, [returned]);
  return [text, setText] as const;
}

/** Ein Textfeld mit einem Knopf; nach dem Absenden ist es leer. */
function Ask({ label, placeholder, button, disabled, returned, onRestored, onSend }: { label: string; placeholder?: string; button: string; disabled?: boolean; returned?: string; onRestored: () => void; onSend: (text: string) => void }) {
  const [text, setText] = useReturned(returned, onRestored);
  return (
    <form className="ask" onSubmit={(e) => { e.preventDefault(); if (!text.trim()) return; onSend(text.trim()); setText(""); }}>
      <label>{label}<textarea rows={3} value={text} placeholder={placeholder} onChange={(e) => setText(e.target.value)} /></label>
      <div className="actions"><button className="primary" disabled={disabled || !text.trim()}>{button}</button></div>
    </form>
  );
}

const team = (room: Room) => room.stellen.map(({ rolle, anzahl }) => `${anzahl} × ${rolle}`).join(", ") || "keine Stellen";

export function ProposalCard({ proposal, view, disabled, send }: { proposal: Proposal; view: FirmaView; disabled: boolean; send: Send }) {
  const [projekte, setProjekte] = useState<Record<string, string>>({});
  const [umzug, setUmzug] = useState<Record<string, string>>({});
  const { plan, diff, besetzt } = proposal;
  const open = plan.raeume.filter((room) => room.projekt === OPEN_PROJECT);
  const targets = plan.raeume.filter((room) => room.art === "workspace");
  const ready = open.every((room) => projekte[room.id]) && besetzt.every((id) => umzug[id]);
  const mark = (id: string) => (diff.added.includes(id) ? "neu" : diff.changed.includes(id) ? "geändert" : "bleibt");
  const old = (id: string) => view.firma?.raeume.find((room) => room.id === id)?.name ?? id;
  return (
    <section className="proposal" aria-label="Vorschlag">
      <h2>Vorschlag: {plan.name}</h2>
      <ul>
        {plan.raeume.map((room) => (
          <li key={room.id}>
            <strong>{room.name}</strong> <span className="hint">{mark(room.id)}</span>
            <div className="hint">{room.art === "workspace" ? team(room) : "Gemeinschaftsraum"}{room.projekt && room.projekt !== OPEN_PROJECT && <> · <span title={room.projekt}>{folderName(room.projekt)}</span></>}</div>
            {room.projekt === OPEN_PROJECT && (
              <label>Projekt für {room.name}
                <select value={projekte[room.id] ?? ""} onChange={(e) => setProjekte({ ...projekte, [room.id]: e.target.value })}>
                  <option value="" disabled>Bitte wählen</option>
                  {view.bekannt.map((folder) => <option key={folder} value={folder}>{folder}</option>)}
                </select>
              </label>
            )}
          </li>
        ))}
        {diff.removed.map((id) => <li key={id}><strong>{old(id)}</strong> <span className="error">fällt weg</span></li>)}
      </ul>
      {besetzt.map((id) => (
        <label key={id}>Wohin mit den Leuten aus {old(id)}?
          <select value={umzug[id] ?? ""} onChange={(e) => setUmzug({ ...umzug, [id]: e.target.value })}>
            <option value="" disabled>Bitte wählen</option>
            {targets.map((room) => <option key={room.id} value={room.id}>nach {room.name}</option>)}
            <option value={FIRE}>entlassen</option>
          </select>
        </label>
      ))}
      {open.length > 0 && view.bekannt.length === 0 && <p className="hint">Es ist noch kein Projekt bekannt. Öffne den Ordner einmal über die Ordnerauswahl.</p>}
      <div className="actions">
        <button className="primary" disabled={disabled || !ready} onClick={() => send({ type: "firma_adopt", projekte, umzug })}>Übernehmen</button>
        <button className="quiet" onClick={() => send({ type: "firma_drop" })}>Verwerfen</button>
      </div>
    </section>
  );
}

function Candidate({ person, raeume, disabled, send }: { person: NewAgent; raeume: Room[]; disabled: boolean; send: Send }) {
  const [edited, setEdited] = useState(person);
  const change = (part: Partial<NewAgent>) => setEdited({ ...edited, ...part });
  return (
    <section className="proposal" aria-label="Bewerbung">
      <h2>Vorschlag: {person.name}</h2>
      <label>Name<input value={edited.name} onChange={(e) => change({ name: e.target.value })} /></label>
      <label>Rolle<input value={edited.rolle} onChange={(e) => change({ rolle: e.target.value })} /></label>
      <label>Raum<select value={edited.raum} onChange={(e) => change({ raum: e.target.value })}>{raeume.map((room) => <option key={room.id} value={room.id}>{room.name}</option>)}</select></label>
      <label>Stellenbeschreibung<textarea rows={4} value={edited.beschreibung} onChange={(e) => change({ beschreibung: e.target.value })} /></label>
      <div className="actions">
        <button className="primary" disabled={disabled || !edited.name.trim() || !edited.rolle.trim()} onClick={() => send({ type: "firma_hire", person: edited })}>Einstellen</button>
        <button className="quiet" onClick={() => send({ type: "firma_drop" })}>Verwerfen</button>
      </div>
    </section>
  );
}

export function recordLabel({ auftraege, quote, nachbesserungen }: RecordSummary): string {
  if (auftraege === 0) return "noch keine Aufträge";
  const jobs = `${auftraege} ${auftraege === 1 ? "Auftrag" : "Aufträge"}`;
  return `${jobs} · ${quote === null ? "zu wenig Daten" : `${Math.round(quote * 100)} % bestanden`} · ${nachbesserungen} Nachbesserungen`;
}

function Person({ agent, jobs, mates, disabled, send }: { agent: AgentView; jobs: Job[]; mates: AgentView[]; disabled: boolean; send: Send }) {
  const [heir, setHeir] = useState("");
  const mine = jobs.filter((job) => job.agent === agent.id && job.status !== "fertig");
  const current = mine.find((job) => WORKING.includes(job.status)) ?? mine[0];
  // Teile eines gemeinsamen Plans sind Arbeit, aber kein eigener Auftrag
  const own = mine.filter((job) => !job.teil);
  return (
    <details className="list">
      <summary><span>{agent.name}</span><span className="hint">{agent.rolle}</span><span className="value">{current ? [current.teil && `${current.teil.aufgabe} ${current.teil.titel}`, ORDER_STATUS_LABELS[current.status]].filter(Boolean).join(" · ") : "frei"}</span></summary>
      <div className="person">
        <p>{agent.beschreibung}</p>
        <p className="hint">{recordLabel(agent.akte)}</p>
        {agent.einwaende.length > 0 && <><h3>Letzte Einwände</h3><ul>{agent.einwaende.map((text, i) => <li key={i}>{text}</li>)}</ul></>}
        <div className="actions">
          {own.length > 0 && (
            <label>Offene Arbeit ({own.length})
              <select value={heir} onChange={(e) => setHeir(e.target.value)}>
                <option value="">verwerfen</option>
                {mates.map((mate) => <option key={mate.id} value={mate.id}>an {mate.name}</option>)}
              </select>
            </label>
          )}
          <Confirm label="Entlassen" question={own.length && !heir ? `${agent.name} entlassen und die offene Arbeit löschen?` : `${agent.name} entlassen?`} disabled={disabled}
            onConfirm={() => send({ type: "firma_fire", id: agent.id, ...(heir ? { nach: heir } : {}) })} />
        </div>
      </div>
    </details>
  );
}

/** Zweiter Klick an derselben Stelle, erst dann geschieht es. */
function Confirm({ label, question, disabled, onConfirm }: { label: string; question: string; disabled?: boolean; onConfirm: () => void }) {
  const [asking, setAsking] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const declined = useRef(false);
  useEffect(() => { if (!asking && declined.current) { declined.current = false; trigger.current?.focus(); } }, [asking]);
  if (!asking) return <button ref={trigger} disabled={disabled} onClick={() => setAsking(true)}>{label}</button>;
  return (
    <span className="sure" role="group" aria-label={question}>
      <span>{question}</span>
      <button className="primary" disabled={disabled} onClick={() => { setAsking(false); onConfirm(); }}>Ja</button>
      <button autoFocus onClick={() => { declined.current = true; setAsking(false); }}>Nein</button>
    </span>
  );
}

/** Befehlszeilen so, wie der Server sie speichert. */
const lines = (text: string) => text.split("\n").map((line) => line.trim()).filter(Boolean).join("\n");

/** Ein neuer gespeicherter Wert kommt an, außer im Feld steht inzwischen etwas anderes. */
export const followSaved = (text: string, before: string, saved: string): string => (text === before || lines(text) === saved ? saved : text);

function useSaved(saved: string) {
  const [field, setField] = useState({ saved, text: saved });
  if (field.saved !== saved) setField({ saved, text: followSaved(field.text, field.saved, saved) });
  return [field.text, (text: string) => setField((old) => ({ ...old, text }))] as const;
}

function Setup({ folder, view, disabled, send }: { folder: string; view: FirmaView; disabled: boolean; send: Send }) {
  const saved = view.projekte[folder] ?? { einrichten: "", pruefen: [] };
  const [einrichten, setEinrichten] = useSaved(saved.einrichten);
  const [pruefen, setPruefen] = useSaved(saved.pruefen.join("\n"));
  const [einzeln, setEinzeln] = useSaved(saved.einzeln ? "ja" : "");
  return (
    <details className="list">
      <summary><span>Befehle für {folderName(folder)}</span><span className="value">{saved.pruefen.length ? `${saved.pruefen.length} Prüfungen` : "keine Prüfung"}</span></summary>
      <div className="person">
        <p className="hint">Diese Befehle laufen ohne weitere Rückfrage auf deinem Rechner, im Hauptordner des Repos.</p>
        <label>Einmal in jedem neuen Workspace<input value={einrichten} placeholder="bun install" onChange={(e) => setEinrichten(e.target.value)} /></label>
        <label>Nach jeder Umsetzung, ein Befehl je Zeile<textarea rows={3} value={pruefen} placeholder={"bun run check\nbun test"} onChange={(e) => setPruefen(e.target.value)} /></label>
        <label className="check"><input type="checkbox" checked={einzeln === "ja"} onChange={(e) => setEinzeln(e.target.checked ? "ja" : "")} />Prüfungen nur einzeln, zum Beispiel bei festen Ports</label>
        <div className="actions"><button disabled={disabled} onClick={() => send({ type: "firma_setup", projekt: folder, setup: { einrichten, pruefen: pruefen.split("\n"), einzeln: einzeln === "ja" } })}>Speichern</button></div>
      </div>
    </details>
  );
}

function RoomCard({ room, view, disabled, returned, onRestored, send }: { room: Room; view: FirmaView; disabled: boolean; returned?: FirmaMessage; onRestored: () => void; send: Send }) {
  const people = view.agenten.filter((agent) => agent.raum === room.id);
  const mine = returned?.type === "firma_assign" && (returned.an === room.id || people.some((agent) => agent.id === returned.an)) ? returned : undefined;
  const [to, setTo] = useState(mine?.an ?? room.id);
  const title = `firma-raum-${room.id}`;
  if (room.art !== "workspace") return <section aria-labelledby={title}><h2 id={title}>{room.name}</h2><p className="hint">Gemeinschaftsraum</p></section>;
  return (
    <section aria-labelledby={title}>
      <h2 id={title}>{room.name}</h2>
      <p className="hint path">{room.projekt}</p>
      {people.length === 0 && <p className="hint">Hier arbeitet niemand.</p>}
      <div>
        {people.map((agent) => <Person key={agent.id} agent={agent} jobs={view.auftraege} mates={people.filter((mate) => mate.id !== agent.id)} disabled={disabled} send={send} />)}
        {room.projekt && <Setup key={room.projekt} folder={room.projekt} view={view} disabled={disabled} send={send} />}
      </div>
      {people.length > 0 && (
        <>
          <label>Auftrag an
            <select value={people.some((agent) => agent.id === to) ? to : room.id} onChange={(e) => setTo(e.target.value)}>
              <option value={room.id}>den Raum</option>
              {people.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
            </select>
          </label>
          <Ask label="Was ist zu tun?" button="Auftrag geben" disabled={disabled} returned={mine?.auftrag} onRestored={onRestored} onSend={(auftrag) => send({ type: "firma_assign", an: people.some((agent) => agent.id === to) ? to : room.id, auftrag })} />
          {room.projekt && <RoomPlans key={room.projekt} projekt={room.projekt} an={people.some((agent) => agent.id === to) ? to : room.id} raum={!people.some((agent) => agent.id === to)} disabled={disabled} send={send} />}
        </>
      )}
    </section>
  );
}

export function UnifiedDiff({ text }: { text: string }) {
  // Im Hunk ist „--- x“ eine gelöschte Zeile „-- x“, keine Kopfzeile
  let hunk = false;
  const kind = (line: string) => {
    if (line.startsWith("diff --git")) { hunk = false; return "head"; }
    if (line.startsWith("@@")) { hunk = true; return "head"; }
    if (!hunk && /^(\+\+\+|---|diff |index )/.test(line)) return "head";
    return line.startsWith("+") ? "add" : line.startsWith("-") ? "del" : "same";
  };
  return <pre className="diff"><code>{text.split("\n").map((line, i) => <span key={i} className={`line ${kind(line)}`}>{line}{"\n"}</span>)}</code></pre>;
}

/** Was ein geteilter Plan über seine Teile braucht. */
interface Team { parts: Job[]; names: Record<string, string>; runs: ReadonlySet<string>; onOpen: (id: string) => void }

export function Order({ job, projekt, run, who, team, disabled, returned, onRestored, send, onBack }: { job: Job; projekt?: string; run?: UiJob; who: string; team?: Team; disabled: boolean; returned?: FirmaMessage; onRestored: () => void; send: Send; onBack: () => void }) {
  const [diff, setDiff] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useReturned(returned?.type === "firma_back" && returned.id === job.id ? returned.text : undefined, onRestored);
  const newer = useNewerPlan(job, projekt);
  const [useNewer, setUseNewer] = useState(true);
  const working = WORKING.includes(job.status);
  // Über ein Teil entscheidet nur der gemeinsame Plan; sein Ordner trägt schon die nächste Aufgabe
  const part = Boolean(job.teil);
  const key = part ? "" : diffKey(job);
  useEffect(() => {
    if (!key) { setDiff(""); setError(""); return; }
    let current = true;
    void fetch(`/api/firma/diff?id=${encodeURIComponent(job.id)}`).then(async (r) => {
      if (!r.ok) throw new Error(await r.text());
      const { diff: text } = (await r.json()) as { diff: string };
      if (current) { setDiff(text); setError(""); }
    }).catch((e: Error) => { if (current) setError(e.message); });
    return () => { current = false; };
  }, [job.id, key]);
  const back = ["zur_abnahme", "gescheitert", "angehalten"].includes(job.status);
  return (
    <div className="settings firma">
      <div className="actions"><button className="quiet" autoFocus onClick={onBack}>{part ? "← Zurück zum Plan" : "← Zurück zur Firma"}</button></div>
      <section>
        <h1>{job.auftrag.split("\n")[0]}</h1>
        <p className="hint">{who} · {statusLabel(job)}{job.runde > 1 && ` · Runde ${job.runde}`}</p>
        {job.bericht && !working && <pre className="report">{job.bericht}</pre>}
      </section>
      {!part && !working && job.status !== "fertig" && (
        <section aria-label="Entscheiden">
          <div className="actions">
            {job.status === "zur_abnahme" && <button className="primary" disabled={disabled} onClick={() => send({ type: "firma_accept", id: job.id })}>Abnehmen</button>}
            {job.status === "angehalten" && <button className="primary" disabled={disabled} onClick={() => send({ type: "firma_resume", id: job.id })}>Fortsetzen</button>}
            {job.status === "wartet" && !job.geteilt && <button disabled={disabled} onClick={() => send({ type: "firma_front", id: job.id })}>Vorziehen</button>}
            <Confirm label="Verwerfen" question="Auftrag und Arbeit löschen?" disabled={disabled} onConfirm={() => { send({ type: "firma_discard", id: job.id }); }} />
          </div>
          {back && (
            <>
              <label>Rückmeldung<textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Was soll anders werden?" /></label>
              {newer && <NewerPlan plan={newer} checked={useNewer} onChange={setUseNewer} />}
              <div className="actions"><button disabled={disabled || (job.status === "zur_abnahme" && !note.trim())} onClick={() => { send({ type: "firma_back", id: job.id, text: note, ...(newer && useNewer ? { digest: newer.digest } : {}) }); setNote(""); }}>Zurückgeben</button></div>
            </>
          )}
        </section>
      )}
      {job.geteilt && team && <SharedTasks stand={job.stand} parts={team.parts.filter((other) => other.teil?.von === job.id)} names={team.names} runs={team.runs} onOpen={team.onOpen} />}
      {error && <p className="error" role="alert">{error}</p>}
      {diff && <section><h2>Änderungen</h2><UnifiedDiff text={diff} /></section>}
      {run && <section className="course"><JobDetail job={part ? { ...run, stoppable: false } : run} cwd={job.workspace?.path ?? ""} send={(message) => { if (message.type === "stop_job") send({ type: "firma_stop", id: message.id }); }} onBack={onBack} /></section>}
      {working && !part && run?.status !== "running" && <p className="hint">{!job.geteilt && "Der Workspace wird vorbereitet … "}<button disabled={disabled} onClick={() => send({ type: "firma_stop", id: job.id })}>Anhalten</button></p>}
    </div>
  );
}

export function Firma({ state, hint, error, returned, online, send, onDismiss, onRestored }: { state: FirmaState | null; hint?: string; error: string; returned?: FirmaMessage; online: boolean; send: Send; onDismiss: () => void; onRestored: () => void }) {
  const [selected, setSelected] = useState("");
  const list = useRef<HTMLDivElement>(null);
  /** zuletzt offener Auftrag, dorthin geht der Fokus zurück */
  const left = useRef("");
  useEffect(() => {
    if (!selected && left.current) list.current?.querySelector<HTMLElement>(`[data-order="${left.current}"]`)?.focus();
    left.current = selected;
  }, [selected]);
  const open = (id: string) => { onDismiss(); setSelected(id); };
  if (hint || !state) return <div className="settings firma"><h1>Firma</h1><p className="hint">{hint ?? "Lädt …"}</p></div>;
  const { view, jobs } = state;
  const { firma, vorschlag, bewerbung, denkt, auftraege } = view;
  const blocked = !online || denkt;
  // Vorschläge brauchen das Modell, und das hat gerade der Auftrag
  const working = auftraege.some((job) => WORKING.includes(job.status));
  const wait = working && <p className="hint">Vorschläge gibt es erst, wenn kein Auftrag mehr läuft.</p>;
  const names = Object.fromEntries(view.agenten.map((agent) => [agent.id, agent.name]));
  const roomName = (job: Job) => firma?.raeume.find((room) => room.id === job.raum)?.name ?? job.raum;
  // Ein gemeinsamer Plan gehört dem Raum; seine Teile sind keine eigenen Aufträge
  const who = (job: Job) => (job.geteilt ? roomName(job) : names[job.agent] ?? "nicht mehr hier");
  const orders = auftraege.filter((job) => !job.teil);
  const order = auftraege.find((job) => job.id === selected);
  const waiting = orders.filter((job) => job.status === "wartet").length;
  const workrooms = firma?.raeume.filter((room) => room.art === "workspace") ?? [];
  return (
    <>
    {error && <div className="firma-alert"><p className="error" role="alert">{error}</p><button className="quiet" aria-label="Meldung schließen" onClick={onDismiss}>Schließen</button></div>}
    {order && <Order key={order.id} job={order} projekt={firma?.raeume.find((room) => room.id === order.raum)?.projekt} run={jobs.find((job) => job.id === order.id)} who={who(order)} team={{ parts: auftraege.filter((job) => job.teil), names, runs: new Set(jobs.map((job) => job.id)), onOpen: open }} disabled={!online} returned={returned} onRestored={onRestored} send={send} onBack={() => open(order.teil?.von ?? "")} />}
    {/* nur versteckt, damit Getipptes und Aufgeklapptes bleibt */}
    <div hidden={Boolean(order)} ref={list}>
    <div className="settings firma">
      <h1>{firma?.name ?? "Firma"}</h1>
      {denkt && <p className="hint" role="status">Das Modell macht einen Vorschlag …</p>}
      {vorschlag && <ProposalCard key={JSON.stringify(vorschlag)} proposal={vorschlag} view={view} disabled={blocked} send={send} />}
      {bewerbung && <Candidate key={JSON.stringify(bewerbung)} person={bewerbung} raeume={workrooms} disabled={blocked} send={send} />}
      {orders.length > 0 && (
        <section>
          <h2>Aufträge</h2>
          {view.pausiert ? <p className="hint">Angehalten. {waiting === 1 ? "Ein Auftrag wartet." : `${waiting} Aufträge warten.`} <button disabled={!online} onClick={() => send({ type: "firma_pause", on: false })}>Weiterarbeiten</button></p>
            : <p className="hint">{view.plaetze > 1 ? `Bis zu ${view.plaetze} Personen arbeiten gleichzeitig.` : "Es arbeitet immer nur eine Person, weil es nur eine Grafikkarte gibt."} <button disabled={!online} onClick={() => send({ type: "firma_pause", on: true })}>Nach dem laufenden anhalten</button></p>}
          <div className="plan-list">
            {orders.map((job) => (
              <button key={job.id} data-order={job.id} onClick={() => open(job.id)}>
                <span className="name">{job.auftrag.split("\n")[0]}<small>{job.geteilt ? roomName(job) : `${who(job)} · ${roomName(job)}`}</small></span>
                <span className="value">{statusLabel(job)}</span>
              </button>
            ))}
          </div>
        </section>
      )}
      {firma?.raeume.map((room) => <RoomCard key={room.id} room={room} view={view} disabled={!online} returned={returned} onRestored={onRestored} send={send} />)}
      {workrooms.length > 0 && <section><h2>Einstellen</h2><Ask label="Wen suchst du?" placeholder="Ich brauche jemanden für Tests." button="Vorschlag holen" disabled={blocked || working} returned={returned?.type === "firma_search" ? returned.satz : undefined} onRestored={onRestored} onSend={(satz) => send({ type: "firma_search", satz })} />{wait}</section>}
      <section>
        <h2>{firma ? "Umbauen" : "Firma einrichten"}</h2>
        <Ask label={firma ? "Was soll sich ändern?" : "Wie soll deine Firma aussehen?"} placeholder={firma ? "Bau einen Raum für die Website an." : EXAMPLE} button="Vorschlag holen" disabled={blocked || working} returned={returned?.type === "firma_propose" ? returned.wunsch : undefined} onRestored={onRestored} onSend={(wunsch) => send({ type: "firma_propose", wunsch })} />
        {wait}
        <p className="hint">Du siehst erst eine Vorschau. Geändert wird nichts, bevor du zustimmst.</p>
      </section>
    </div>
    </div>
    </>
  );
}
