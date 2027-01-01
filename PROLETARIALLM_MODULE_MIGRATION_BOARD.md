# ProletariaLLM Module Migration Board

## 1. Zweck

Dieses Dokument ist das konkrete Modul-zu-Modul-Migrationsboard fuer `ProletariaLLM`.

Es uebersetzt den vorhandenen Snapshot in ein arbeitsfaehiges Umbau-Backlog.

Jeder Eintrag beantwortet:

- welches Snapshot-Modul oder Cluster gemeint ist
- welchem Zielmodul es in `ProletariaLLM` zugeordnet wird
- ob wir es `BEHALTEN`, `ERSETZEN`, `SPAETER` oder `STREICHEN`
- welche Prioritaet es hat
- wovon es abhaengt
- wie die Migration grob gedacht ist

## 2. Kategorien

- `BEHALTEN`: funktional retten und unter neue Architektur stellen
- `ERSETZEN`: Funktion behalten, aktuelle technische Form austauschen
- `SPAETER`: nicht fuer den v1-Kern noetig
- `STREICHEN`: bewusst nicht weiterziehen

## 3. Prioritaeten

- `P0`: blockiert den v1-Kern
- `P1`: wichtig fuer v1-Nutzbarkeit
- `P2`: wichtig nach v1 oder fuer Ausbau
- `P3`: optional oder spaeter

## 4. Zielmodullandkarte

Die Zielmodule fuer `ProletariaLLM` sind:

- `core/app`
- `core/agent`
- `core/planning`
- `core/evaluation`
- `provider/core`
- `provider/adapters/*`
- `runtime/tools/*`
- `runtime/operators/browser/*`
- `runtime/operators/desktop/*`
- `state/session`
- `state/app`
- `persistence/*`
- `policy/*`
- `skills/*`
- `plugins/local/*`
- `integrations/*`

## 5. Migrationsboard

| Snapshot-Modul / Cluster | Zielmodul in ProletariaLLM | Kategorie | Priorität | Abhängigkeiten | Migrationsnotizen |
|---|---|---|---|---|---|
| `src/main.tsx` | `core/app` + `client/cli` | ERSETZEN | P0 | keine | Einstiegspunkt funktional wichtig, aber aktuell stark produkt- und providergebunden; neu schneiden in App-Boot, CLI-Surface und Runtime-Start. |
| `src/QueryEngine.ts` | `core/agent/query_engine` | BEHALTEN | P0 | `Tool.ts`, `query.ts`, `state/session` | Einer der wertvollsten Kerne im Snapshot; funktional retten, aber von Claude-spezifischen Providerannahmen lösen. |
| `src/query.ts` | `core/agent/query_loop` | BEHALTEN | P0 | Providervertrag, Tool Runtime | Der operative Tool- und Antwort-Loop soll weitgehend erhalten bleiben, aber auf neues Providerinterface gehoben werden. |
| `src/Tool.ts` | `runtime/tools/contracts` | BEHALTEN | P0 | keine | Zentrale Tool-Vertragsbasis; idealer Startpunkt fuer standardisierte `tool request/result`-Modelle. |
| `src/tools.ts` | `runtime/tools/registry` | BEHALTEN | P0 | Toolverträge, Capability-Matrix | Starke Registry-Logik; auf lokale Zielarchitektur und neue Modulnamen mappen. |
| `src/commands.ts` | `client/cli/commands` | BEHALTEN | P1 | `client/cli`, `core/app` | Command-Idee retten; Kommandooberfläche neu filtern auf v1-relevante Befehle. |
| `src/context.ts` + `src/context/*` | `core/context` | BEHALTEN | P0 | `state/session` | Kontextsammlung essenziell; von produktnahen Annahmen und Claude-Sonderfällen säubern. |
| `src/history.ts` | `persistence/history` | BEHALTEN | P1 | `state/session` | History-Funktionalität erhalten; neue Speicherorte und Formate definieren. |
| `src/bootstrap/state.ts` | `state/app` + `state/session` | BEHALTEN | P0 | `core/app` | Wertvoll für globale Zustände; neu zerlegen in `app state` und `session state`. |
| `src/state/*` | `state/*` | BEHALTEN | P1 | `core/app`, `client/cli` | Der vorhandene Zustandspfad ist nah an der Zielarchitektur; selektiv übernehmen. |
| `src/interactiveHelpers.tsx` | `client/cli/runtime` | BEHALTEN | P1 | `client/cli` | Hilft bei interaktiver Laufzeit; UI-spezifische Teile modernisieren und vereinfachen. |
| `src/replLauncher.tsx` + `src/ink.ts` + `src/ink/*` | `client/cli/repl` | BEHALTEN | P1 | `client/cli/runtime` | Wichtiger Terminal-UX-Kern; viel davon ist direkt nutzbar. |
| `src/services/api/claude.ts` | `provider/core` + `provider/adapters/*` | ERSETZEN | P0 | `core/agent`, `provider/core` | Muss vollständig aus Claude-/Anthropic-Spezifik befreit und in Adapter zerlegt werden. |
| `src/services/api/client.ts` | `provider/core/http_client` | ERSETZEN | P0 | `provider/core` | Clientfunktion behalten, aber neutralisieren und an mehrere Provider anpassbar machen. |
| `src/services/api/bootstrap.ts` | `provider/bootstrap` oder STREICHEN | STREICHEN | P2 | keine | Stark first-party-gebunden; fuer v1 nicht noetig. |
| `src/services/api/filesApi.ts` | `integrations/files_remote` | SPAETER | P2 | Provider/Remote-Konzept | Remote-Datei-API im v1-Kern nicht noetig. |
| `src/services/api/*` sonstige Overage/Quota/Referral | kein Zielmodul | STREICHEN | P2 | keine | Produkt- und Monetarisierungsballast, nicht Teil des user-owned Kerns. |
| `src/utils/model/*` | `provider/model_registry` | BEHALTEN | P0 | `provider/core` | Modell- und Capabilitywissen ist wertvoll, muss aber ent-claudisiert und generalisiert werden. |
| `src/utils/model/providers.js` | `provider/provider_registry` | ERSETZEN | P0 | `provider/core` | Richtung stimmt, aktuelle Annahmen sind zu eng; Basis für saubere Provider-Layer-Neufassung. |
| `src/cost-tracker.ts` + `src/services/api/logging.ts` | `provider/usage` + `observability/usage` | BEHALTEN | P1 | Providervertrag | Nützlich für Kosten-/Usage-Tracking auch im Hybridmodell. |
| `src/services/tools/*` | `runtime/tools/execution` | BEHALTEN | P0 | Toolverträge | Sehr wertvoll für strukturierte Toolausführung und Progress. |
| `src/tools/BashTool/*` | `runtime/tools/shell/bash` | BEHALTEN | P0 | `policy/*` | Kernfähigkeiten für Unix-artige Shellarbeit; Sicherheitslogik unbedingt mitnehmen. |
| `src/tools/PowerShellTool/*` | `runtime/tools/shell/powershell` | BEHALTEN | P0 | `policy/*` | Für Windows essenziell; hoher strategischer Wert für deine reale Zielumgebung. |
| `src/tools/FileReadTool/*` | `runtime/tools/files/read` | BEHALTEN | P0 | Toolverträge | Muss erhalten bleiben; evtl. image/pdf/notebook-Spezialfälle schrittweise freischalten. |
| `src/tools/FileWriteTool/*` | `runtime/tools/files/write` | BEHALTEN | P0 | `policy/*` | Kernfähigkeit. |
| `src/tools/FileEditTool/*` | `runtime/tools/files/edit` | BEHALTEN | P0 | `policy/*` | Kernfähigkeit. |
| `src/tools/GrepTool/*` + `src/tools/GlobTool/*` | `runtime/tools/search/*` | BEHALTEN | P0 | keine | Such- und Dateiauswahlkraft ist Teil der Claude-Code-Parität. |
| `src/tools/NotebookEditTool/*` | `runtime/tools/files/notebook_edit` | SPAETER | P2 | Kern-Filetools | Nützlich, aber nicht P0 für v1. |
| `src/tools/WebFetchTool/*` | `runtime/tools/web/fetch` | BEHALTEN | P1 | `policy/*` | Wichtige Brücke zwischen Code-Agent und Webrecherche. |
| `src/tools/WebSearchTool/*` | `runtime/tools/web/search` | BEHALTEN | P1 | Webfetch | Für spätere Recherche-/Bildungs-/OSINT-Schichten wichtig, aber nicht Kern des ersten Loops. |
| `src/tools/LSPTool/*` | `runtime/tools/code/lsp` | SPAETER | P2 | Kern-Tooling | Stark, aber v1 kann zunächst ohne LSP starten. |
| `src/tools/AgentTool/*` | `runtime/tools/agents/*` | BEHALTEN | P1 | Kern stabil, Provider abstrahiert | Sub-Agentik ist wertvoll; in v1 nur kontrolliert und nach Kernstabilität aktivieren. |
| `src/tools/SendMessageTool/*` | `runtime/tools/agents/message` | BEHALTEN | P2 | AgentTool | Relevant erst, wenn Sub-Agentik aktiv ist. |
| `src/tools/TeamCreateTool/*` + `TeamDeleteTool/*` | `runtime/tools/agents/team` | SPAETER | P3 | AgentTool | Nicht v1-kritisch. |
| `src/tools/Task*Tool/*` + `TodoWriteTool/*` | `runtime/tools/tasks/*` | BEHALTEN | P1 | state/session, persistence | Aufgabenmodell wertvoll; als leichten v1-Tasklayer übernehmen. |
| `src/tasks/*` | `core/tasks` | BEHALTEN | P1 | `runtime/tools/tasks/*` | Taskinfrastruktur behalten, aber nur soweit sie v1 trägt. |
| `src/utils/permissions/*` | `policy/permissions/*` | BEHALTEN | P0 | Tool Runtime | Enorm wertvoll; als eigenes Kernmodul herauslösen. |
| `src/tools/EnterPlanModeTool/*` + `ExitPlanModeTool/*` | `core/planning/modes` | BEHALTEN | P1 | `core/planning` | Planmodus als UX- und Arbeitsmodus behalten. |
| `src/tools/EnterWorktreeTool/*` + `ExitWorktreeTool/*` | `runtime/tools/git/worktree` | BEHALTEN | P1 | Git-Kontext | Hilfreich für isoliertes Arbeiten; später aktivieren, aber nicht verlieren. |
| `src/utils/git*` + `src/tools/shared/gitOperationTracking.ts` | `runtime/tools/git/*` | BEHALTEN | P0 | keine | Git-Bewusstsein ist zentral für Claude-Code-Parität. |
| `src/utils/sessionStorage.ts` + verwandte Persistenzpfade | `persistence/sessions` | BEHALTEN | P0 | `state/session` | Resume und Verlauf retten. |
| `src/memdir/*` | `persistence/memory` | BEHALTEN | P1 | Session/Persistence | Nützlich für spätere Wissens- und Bildungsmodi; für v1 schlank halten. |
| `src/skills/*` | `skills/*` | BEHALTEN | P2 | Core stabil | Skillsystem ist sehr passend zu Proletaria, aber erst nach Kernstabilität. |
| `src/skills/bundled/claudeApi*` + `claudeInChrome*` | `skills/*` | ERSETZEN | P2 | neue Provider-/Browserruntime | Skills mit Claude-spezifischer Identität oder Handofflogik neu denken. |
| `src/utils/plugins/*` + `src/plugins/*` | `plugins/local/*` | ERSETZEN | P2 | Skills/Tools stabil | Pluginidee behalten, Marketplace- und Produktballast abwerfen. |
| `src/services/mcp/*` + MCP-Tools | `integrations/mcp/*` | BEHALTEN | P1 | Provider/Tool Runtime | MCP ist strategisch wichtig für offene Erweiterbarkeit. |
| `src/bridge/*` | `integrations/ide_bridge/*` | SPAETER | P2 | Kern stabil | IDE-Bridge ist wertvoll, aber kein P0 für v1. |
| `src/commands/desktop/*` | `client/cli/commands/desktop` + `runtime/operators/desktop/*` | ERSETZEN | P1 | neue Desktop-Operatoren | Der aktuelle Command ist eher Handoff; für ProletariaLLM brauchen wir echte Desktopoperatoren. |
| `src/commands/chrome/*` | `client/cli/commands/browser` + `runtime/operators/browser/*` | ERSETZEN | P1 | neue Browser-Operatoren | Ähnlich: Browserfähigkeit muss als lokale Runtime neu aufgebaut werden. |
| `src/tools/WebBrowserTool/*` | `runtime/operators/browser/*` | ERSETZEN / BEHALTEN TEILWEISE | P1 | Browserruntime | Wenn vorhanden, als Ausgangspunkt prüfen; das Modul soll in einen klaren Browseroperator überführt werden. |
| `src/tools/TerminalCaptureTool/*` | `runtime/tools/shell/terminal_capture` | SPAETER | P2 | Shellruntime | Nützlich, aber nicht P0. |
| `src/commands/review.ts` + Review-Unterbau | `runtime/modes/review` | SPAETER | P2 | Core, git, provider | Reviewfähigkeit später erhalten, aber nicht P0. |
| `src/commands/doctor/*` | `client/cli/commands/doctor` | BEHALTEN | P2 | App-Boot | Hilfreich für Diagnostik und Hardware-/Providerchecks. |
| `src/services/analytics/*` | `observability/*` oder STREICHEN | STREICHEN / SPAETER | P3 | keine | Produkttelemetrie größtenteils nicht Teil des user-owned Kerns. |
| `src/utils/telemetry/*` | `observability/*` | SPAETER | P2 | Kern stabil | Nur lokale Diagnostik behalten, nicht Produkttelemetrie replizieren. |
| `src/voice/*` | `modes/voice/*` | SPAETER | P3 | Client stabil | Kein v1-Kern. |
| `src/buddy/*` | kein Zielmodul | STREICHEN | P3 | keine | Kein Arbeitskernnutzen. |
| `src/remote/*` + `src/server/*` | `integrations/remote/*` | SPAETER | P3 | Kern stabil | Interessant für spätere gemeinsame oder entfernte Nutzung, nicht v1. |
| `src/utils/swarm/*` | `runtime/agents/swarm/*` | SPAETER | P2 | AgentTool, Provider abstrahiert | Potenziell stark, aber für v1 nicht Kern. |
| `src/coordinator/*` | `runtime/agents/coordinator/*` | SPAETER | P3 | Swarm/Agentik | Erst nach tragfähigem Einzelagenten. |
| `src/outputStyles/*` | `client/output/*` | SPAETER | P3 | UI stabil | Sekundär. |
| `src/vim/*` + `src/keybindings/*` | `client/input/*` | SPAETER | P3 | CLI stabil | Nice-to-have. |
| `src/migrations/*` | `config/migrations` | SPAETER | P3 | Configschema | Erst relevant, wenn eigenes stabiles Configmodell existiert. |
| `src/schemas/*` | `config/schema` | BEHALTEN | P1 | Configmodell | Zod-/Schemastruktur wertvoll. |
| `src/types/*` | `shared/types/*` | BEHALTEN | P0 | fast alle Module | Typen sind essentielle Migrationsbrücke. |
| `src/services/lsp/*` | `integrations/lsp/*` | SPAETER | P2 | Code-Tooling | Nicht P0. |
| `src/services/plugins/*` | `plugins/local/*` | ERSETZEN | P2 | lokales Pluginsystem | Nur lokale, user-owned Erweiterungslogik behalten. |
| `src/services/compact/*` | `core/context/compaction` | BEHALTEN | P1 | Agent Core | Kontextkompaktierung ist für lange Arbeitssessions strategisch wichtig. |
| `src/utils/conversationRecovery.ts` + `sessionRestore.ts` | `persistence/resume` | BEHALTEN | P1 | Persistence | Sehr nützlich für Langzeitarbeit. |
| `src/tools/ToolSearchTool/*` | `runtime/tools/discovery/*` | SPAETER | P2 | MCP/Plugins | Später wertvoll, nicht P0. |
| `src/tools/ConfigTool/*` | `client/cli/commands/config` oder `runtime/tools/config` | BEHALTEN | P2 | Configschema | Für v1 schlank halten. |
| `src/commands/model/*` + `effort/*` + `fast/*` | `client/cli/commands/provider_config` | BEHALTEN | P1 | Provider Layer | Wichtige Nutzerkontrolle über Modelle und Ausführungsmodi. |

## 6. Migrationsreihenfolge nach Clustern

### Cluster A: P0 Kern

- `main.tsx`
- `QueryEngine.ts`
- `query.ts`
- `Tool.ts`
- `tools.ts`
- `context.ts`
- `types/*`
- `services/tools/*`
- `BashTool`
- `PowerShellTool`
- `FileReadTool`
- `FileWriteTool`
- `FileEditTool`
- `GrepTool`
- `GlobTool`
- `utils/permissions/*`
- Session-/Persistenzkern
- Git-Utilities

### Cluster B: P0/P1 Provider-Neubau

- `services/api/claude.ts`
- `services/api/client.ts`
- `utils/model/*`
- `utils/model/providers.js`
- modell- und usage-nahe Utilities

### Cluster C: P1 Arbeitsnutzbarkeit

- Tasktools
- Config/Model/Effort/Fast-Befehle
- kompakter Kontext-/Resume-Komfort
- Doctor/Diagnose

### Cluster D: P1 Umweltmacht

- Browseroperatoren
- Desktopoperatoren
- Handoff- und Bridge-Reste in echte Runtime überführen

### Cluster E: P2 Ausbau

- Skills
- lokale Plugins
- MCP-Ausbau
- Agentik/Sub-Agentik
- Reviewmodus

### Cluster F: P3 Später oder weg

- Marketplace-Ballast
- Buddy
- Voice
- Remote-/Server-Breite
- Produkttelemetrie

## 7. Harte Architekturentscheide aus dem Board

### Entscheidung 1

Der wertvollste Teil des Snapshots ist die Runtime, nicht die Produktintegration.

### Entscheidung 2

Provider, Desktop und Browser werden nicht “drangepflastert”, sondern als neue Kernmodule geschnitten.

### Entscheidung 3

Windows-/PowerShell-Fähigkeit ist kein Nebenthema, sondern Teil der Paritätsstrategie.

### Entscheidung 4

Plugin-/Skill-Erweiterbarkeit bleibt, aber erst nach Stabilisierung des Arbeitskerns.

## 8. Board in Arbeit überführen

Die nächste direkte Folge aus diesem Board ist:

1. `Cluster A` in ein erstes Umsetzungsboard zerlegen
2. pro P0-Cluster ein Zielverzeichnis und eine Verantwortlichkeit definieren
3. eine erste Zielstruktur fuer das neue Repo festlegen
4. dann den Build- und Kernloop zuerst herstellen

