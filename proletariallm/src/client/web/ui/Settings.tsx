import { useState } from "react";
import type { PermissionMode } from "@/shared/types";
import type { ClientMessage, UiEntry, UiInfo, UiStatus } from "../state";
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
        <List title="Skills" entries={info.skills} search />
        <List title="Befehle" entries={info.commands} search />
        <List title="Subagenten" entries={info.agents} search />
        <List title="Werkzeuge" entries={info.tools} search />
        <List title="Plugins" entries={info.plugins} />
        <List title="MCP" entries={info.mcp} />
        <p className="row"><span>Hooks</span><span className="value">{info.hooks} aktiv, Guard {info.guard ? "an" : "aus"}</span></p>
      </section>
      <p className="hint">Modell und Erweiterungen änderst du in <code>settings.json</code>. Rechte und Denken wirken sofort.</p>
    </div>
  );
}
