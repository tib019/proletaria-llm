import { useRef, useState } from "react";
import type { PermissionMode } from "@/shared/types";
import type { ClientMessage, ExtensionPreview, InstalledExtension, UiEntry, UiInfo, UiStatus } from "../state";
import { Icon } from "./Icon";
import { MODES } from "./labels";
import { matches } from "./Palette";

function List({ title, entries, search = false }: { title: string; entries: UiEntry[]; search?: boolean }) {
  const [query, setQuery] = useState("");
  const errors = entries.filter((e) => e.error).length;
  const shown = matches(entries.map((e) => ({ id: e.name, label: e.name, hint: e.detail })), query);
  return (
    <details className="list">
      <summary><Icon name="chevron" className="chevron" /><span>{title}</span>{errors > 0 && <span className="error">{errors} nicht verbunden</span>}<span className="value">{entries.length}</span></summary>
      {search && <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`${title} durchsuchen`} aria-label={`${title} durchsuchen`} />}
      <dl>{shown.map((e, i) => <div key={`${e.id}-${i}`}><dt>{e.label}</dt><dd className={entries.find((x) => x.name === e.id)?.error ? "error" : ""}>{e.hint}</dd></div>)}</dl>
      {shown.length === 0 && <p className="hint">{query ? "Nichts gefunden." : "Keine eingerichtet."}</p>}
    </details>
  );
}

const KIND = { plugin: "Plugin", skill: "Skill" };

/** Fehler kommen als Text mit Status 400 */
async function post<T>(path: string, body: FormData | object): Promise<T> {
  const response = await fetch(path, body instanceof FormData ? { method: "POST", body } : { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });
  if (!response.ok) throw new Error((await response.text()) || `Fehler ${response.status}`);
  return (await response.json()) as T;
}

/** Ein Ordner bringt je Datei seinen Pfad mit; .git bliebe ohnehin draußen und sprengte nur die Größengrenze */
export function uploadForm(files: Iterable<File>): FormData {
  const form = new FormData();
  for (const file of files) {
    const path = file.webkitRelativePath || file.name;
    if (/(^|\/)(\.git|__MACOSX)\//.test(path)) continue;
    form.append("file", file);
    form.append("path", path);
  }
  return form;
}

export function UploadPreview({ preview, allowed, busy, onAllow, onInstall, onCancel }: {
  preview: ExtensionPreview; allowed: boolean; busy: boolean; onAllow: (value: boolean) => void; onInstall: () => void; onCancel: () => void;
}) {
  const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  return (
    <div className="upload" role="group" aria-label="Vorschau">
      <p><strong>{preview.names.join(", ")}</strong> <span className="hint">{KIND[preview.kind]}</span></p>
      {preview.description && <p>{preview.description}</p>}
      <p className="hint">{`${count(preview.skills.length, "Skill", "Skills")}, ${count(preview.commands.length, "Befehl", "Befehle")}, ${count(preview.agents.length, "Agent", "Agenten")}`}</p>
      {preview.replaces && <p className="hint">Ersetzt deine frühere Installation.</p>}
      {preview.programs.length > 0 && (
        <>
          <p>Diese Programme bringt das Plugin mit. Sie laufen auf deinem Rechner und dürfen alles, was du darfst.</p>
          <dl>{preview.programs.map((program, i) => <div key={i}><dt>{program.what}</dt><dd><code>{program.command}</code></dd></div>)}</dl>
          <label><input type="checkbox" checked={allowed} onChange={(e) => onAllow(e.target.checked)} /><span>Diese Programme starten dürfen<small>Ohne Häkchen wird alles Übrige installiert.</small></span></label>
        </>
      )}
      <div className="actions">
        <button className="primary" disabled={busy} onClick={onInstall}>Installieren</button>
        <button className="quiet" disabled={busy} onClick={onCancel}>Abbrechen</button>
      </div>
    </div>
  );
}

function Extensions({ installed }: { installed: InstalledExtension[] }) {
  const [preview, setPreview] = useState<ExtensionPreview | null>(null);
  const [allowed, setAllowed] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; error?: boolean } | null>(null);
  const archive = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  const run = async (job: () => Promise<void>) => {
    setBusy(true); setResult(null);
    try { await job(); }
    catch (error) { setResult({ text: error instanceof Error ? error.message : String(error), error: true }); }
    finally { setBusy(false); }
  };
  const inspect = (input: HTMLInputElement) => {
    const files = [...(input.files ?? [])];
    // Sonst meldet dieselbe Auswahl beim zweiten Mal keine Änderung
    input.value = "";
    if (files.length === 0) return;
    setPreview(null); setAllowed(false);
    void run(async () => setPreview(await post<ExtensionPreview>("/api/extensions/inspect", uploadForm(files))));
  };
  const install = ({ token }: ExtensionPreview) => run(async () => {
    // Die Kennung gilt nur einmal, auch wenn es scheitert
    setPreview(null);
    setResult({ text: (await post<{ message: string }>("/api/extensions/install", { token, programs: allowed })).message });
  });
  const remove = ({ kind, name }: InstalledExtension) => run(async () => {
    setRemoving(null);
    setResult({ text: (await post<{ message: string }>("/api/extensions/remove", { kind, name })).message });
  });
  return (
    <>
      <div className="actions">
        <button disabled={busy} onClick={() => archive.current?.click()}>ZIP oder SKILL.md hochladen</button>
        <button disabled={busy} onClick={() => folder.current?.click()}>Ordner hochladen</button>
        <input ref={archive} type="file" accept=".zip,.md" hidden onChange={(e) => inspect(e.target)} />
        <input ref={folder} type="file" {...{ webkitdirectory: "" }} hidden onChange={(e) => inspect(e.target)} />
      </div>
      {busy && <p className="hint" role="status">Einen Moment …</p>}
      {result && <p className={result.error ? "error" : "hint"} role={result.error ? "alert" : "status"}>{result.text}</p>}
      {preview && <UploadPreview preview={preview} allowed={allowed} busy={busy} onAllow={setAllowed} onInstall={() => void install(preview)} onCancel={() => setPreview(null)} />}
      {installed.length > 0 && <h3>Selbst hochgeladen</h3>}
      {installed.map((item) => {
        const id = `${item.kind}:${item.name}`;
        return (
          <div key={id}>
            <p className="row">
              <span>{item.name}</span><span className="hint">{`${KIND[item.kind]}${item.programs ? ", startet Programme" : ""}`}</span>
              <button className="quiet value" disabled={busy} aria-label={`${item.name} entfernen`} onClick={() => setRemoving(id)}>Entfernen</button>
            </p>
            {removing === id && (
              <div className="confirm" role="alert">
                <p>„{item.name}“ samt Dateien entfernen?</p>
                <div className="actions"><button className="primary" disabled={busy} onClick={() => void remove(item)}>Entfernen</button><button className="quiet" onClick={() => setRemoving(null)}>Abbrechen</button></div>
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}

export function Settings({ info, status, send }: { info: UiInfo; status: UiStatus; send: (message: ClientMessage) => void }) {
  const [confirming, setConfirming] = useState<PermissionMode | null>(null);
  const choose = (mode: PermissionMode) => { setConfirming(null); send({ type: "set_mode", mode }); };
  return (
    <div className="settings">
      <h1>Einstellungen</h1>
      <section>
        <h2>Modell</h2>
        <p className="path">{status.model || "–"}</p>
      </section>
      <section>
        <h2 id="modes">Rechte</h2>
        <div className="modes" role="radiogroup" aria-labelledby="modes">
          {MODES.map(({ mode, label, hint, risky }) => (
            <div key={mode} className="mode">
              <label>
                <input type="radio" name="mode" checked={status.mode === mode} onChange={() => (risky ? setConfirming(mode) : choose(mode))} />
                <span>{label}<small>{hint}</small></span>
              </label>
              {confirming === mode && (
                <div className="confirm" role="alert">
                  <p>Der Agent führt dann auch Befehle aus, ohne dich zu fragen.</p>
                  <div className="actions"><button className="primary" onClick={() => choose(mode)}>Trotzdem einschalten</button><button className="quiet" onClick={() => setConfirming(null)}>Abbrechen</button></div>
                </div>
              )}
            </div>
          ))}
        </div>
      </section>
      <section>
        <h2>Denken</h2>
        <label className="toggle">
          <input type="checkbox" role="switch" checked={status.reasoning !== "off"} onChange={(e) => send({ type: "set_reasoning", value: e.target.checked ? "on" : "off" })} />
          <span>Vor der Antwort nachdenken<small>Gründlicher, dauert aber länger.</small></span>
        </label>
      </section>
      <section>
        <h2>Erweiterungen</h2>
        <Extensions installed={info.installed ?? []} />
        <List title="Skills" entries={info.skills} search />
        <List title="Befehle" entries={info.commands} search />
        <List title="Subagenten" entries={info.agents} search />
        <List title="Werkzeuge" entries={info.tools} search />
        <List title="Plugins" entries={info.plugins} />
        <List title="MCP" entries={info.mcp} />
        <p className="row"><span>Hooks</span><span className="value">{info.hooks} aktiv, Guard {info.guard ? "an" : "aus"}</span></p>
      </section>
      <p className="hint">Das Modell und weitere Plugin-Ordner stellst du in <code>settings.json</code> ein. Rechte und Denken wirken sofort.</p>
    </div>
  );
}
