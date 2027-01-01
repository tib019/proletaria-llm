# ProletariaLLM Cluster A Implementation Board

## 1. Zweck

Dieses Dokument definiert den ersten echten Umsetzungsabschnitt fuer `ProletariaLLM`.

`Cluster A` umfasst den `P0`-Kern:

- App- und Session-Start
- Agent Core
- Tool-Vertraege
- Basis-Tool Runtime
- Permissions
- Kontext
- Persistenz
- Git-/Projektbewusstsein

Hier wird entschieden, wie das neue Repo strukturiert wird und in welcher Reihenfolge der Kern entsteht.

## 2. Ziel von Cluster A

Am Ende von `Cluster A` soll es moeglich sein:

- `ProletariaLLM` zu starten
- Eingaben zu verarbeiten
- den Agenten-Loop auszufuehren
- Files lesen und editieren
- Shell/PowerShell auszufuehren
- Suche und Git-Kontext zu nutzen
- den Zustand der Session zu speichern und wieder aufzunehmen

Das ist der erste reale Beweis des Projekts.

## 3. Zielstruktur des neuen Repos

## 3.1 Empfohlene v1-Repo-Struktur

```text
proletariallm/
  package.json / bunfig.toml / tsconfig.json
  README.md
  docs/
  src/
    client/
      cli/
        commands/
        repl/
        render/
    core/
      app/
      agent/
      context/
      planning/
      evaluation/
      tasks/
    provider/
      core/
      adapters/
        local/
        openai_compatible/
    runtime/
      tools/
        contracts/
        registry/
        execution/
        shell/
        files/
        search/
        git/
        tasks/
      operators/
        browser/
        desktop/
    state/
      app/
      session/
    persistence/
      sessions/
      history/
      memory/
    policy/
      permissions/
      safety/
    config/
      schema/
      defaults/
    shared/
      types/
      utils/
    integrations/
      mcp/
      lsp/
      ide_bridge/
    skills/
    plugins/
      local/
```

## 3.2 Zweck dieser Struktur

Die Repo-Struktur erzwingt:

- klare Modulgrenzen
- saubere Trennung von Core und Provider
- echte Tool Runtime statt unkontrollierter Hilfslogik
- spaetere Erweiterbarkeit fuer Browser/Desktop, Skills, MCP, Koordinationsdienst-Anschluss

## 4. Welche Snapshot-Bausteine zuerst in diese Struktur wandern

## 4.1 Erste Migrationsziele

| Snapshot-Baustein | Neues Zielmodul |
|---|---|
| `src/main.tsx` | `src/core/app` + `src/client/cli` |
| `src/QueryEngine.ts` | `src/core/agent/query_engine.ts` |
| `src/query.ts` | `src/core/agent/query_loop.ts` |
| `src/Tool.ts` | `src/runtime/tools/contracts` |
| `src/tools.ts` | `src/runtime/tools/registry` |
| `src/context.ts` | `src/core/context` |
| `src/services/tools/*` | `src/runtime/tools/execution` |
| `src/tools/BashTool/*` | `src/runtime/tools/shell/bash` |
| `src/tools/PowerShellTool/*` | `src/runtime/tools/shell/powershell` |
| `src/tools/FileReadTool/*` | `src/runtime/tools/files/read` |
| `src/tools/FileWriteTool/*` | `src/runtime/tools/files/write` |
| `src/tools/FileEditTool/*` | `src/runtime/tools/files/edit` |
| `src/tools/GrepTool/*` | `src/runtime/tools/search/grep` |
| `src/tools/GlobTool/*` | `src/runtime/tools/search/glob` |
| `src/utils/permissions/*` | `src/policy/permissions` |
| Session-/History-/Resume-nahe Teile | `src/persistence/sessions` + `src/persistence/history` |
| Git-Kontextteile | `src/runtime/tools/git` + `src/core/context` |
| `src/types/*` | `src/shared/types` |

## 5. Cluster A Unterphasen

Cluster A wird in sechs Bauetappen zerlegt.

## 5.1 A0 Repo-Foundation

### Ziel

Das neue Repo technisch ueberhaupt baubar machen.

### Aufgaben

- neues Repo-Geruest anlegen
- Build-/Runtime-Entscheidung festziehen
- `package.json` oder `bun`-Setup
- `tsconfig`
- Grundkonfiguration
- Lint/Test-Skelett

### Ergebnis

Ein nacktes, startbares `ProletariaLLM`-Repo existiert.

### Exit-Kriterium

Ein minimaler Startbefehl funktioniert.

## 5.2 A1 Shared Contracts and Types

### Ziel

Die Vertraege bauen, bevor Kernmodule kopiert werden.

### Aufgaben

- `shared/types`
- `runtime/tools/contracts`
- Message-Typen
- Tool Request/Result-Typen
- Progress-Typen
- Evaluation Result-Typen
- Session- und Context-Typen

### Snapshot-Quellen

- `src/Tool.ts`
- `src/types/*`

### Ergebnis

Die Architektur hat ein stabiles Typ-Fundament.

### Exit-Kriterium

Der neue Core kann gegen gemeinsame Typen kompilieren.

## 5.3 A2 Session and App State

### Ziel

Grundzustand des Systems definieren.

### Aufgaben

- `state/app`
- `state/session`
- Session-Identitaet
- CWD-/Projektkontext
- Message Store
- Toollauf-Kontext

### Snapshot-Quellen

- `src/bootstrap/state.ts`
- `src/state/*`

### Ergebnis

Die Runtime kann eine aktive Session sauber modellieren.

### Exit-Kriterium

Es gibt einen initialisierbaren App- und Sessionzustand.

## 5.4 A3 Agent Core Extraction

### Ziel

Den eigentlichen Agenten-Loop in die neue Struktur ueberfuehren.

### Aufgaben

- `core/agent/query_engine.ts`
- `core/agent/query_loop.ts`
- `core/context/*`
- Nachrichtenfluss
- Tool-loop
- Turn-Lifecycle

### Snapshot-Quellen

- `src/QueryEngine.ts`
- `src/query.ts`
- `src/context.ts`

### Ergebnis

Ein providerunabhaengiger Agentenkern existiert strukturell.

### Abhaengigkeit

A1 und A2 muessen stehen.

### Exit-Kriterium

Der neue Agent Core kann gegen ein Stub-Providerinterface laufen.

## 5.5 A4 Tool Runtime Core

### Ziel

Die ersten harten Kernwerkzeuge nutzbar machen.

### Aufgaben

- `runtime/tools/registry`
- `runtime/tools/execution`
- Shell/Bash
- PowerShell
- File read/write/edit
- grep/glob
- Git-Basis

### Snapshot-Quellen

- `src/tools.ts`
- `src/services/tools/*`
- `src/tools/BashTool/*`
- `src/tools/PowerShellTool/*`
- `src/tools/File*Tool/*`
- `src/tools/GrepTool/*`
- `src/tools/GlobTool/*`

### Ergebnis

`ProletariaLLM` kann echte lokale Arbeitsaktionen ausfuehren.

### Abhaengigkeit

A1 bis A3 muessen stehen.

### Exit-Kriterium

Der Core kann mehrstufige Filesystem-/Shell-Arbeit leisten.

## 5.6 A5 Policy Layer

### Ziel

Die Tool-Runtime absichern.

### Aufgaben

- `policy/permissions/*`
- Rechteebenen
- dangerous action gating
- Shell-/Write-Klassifikation
- Toolapproval-Kontext

### Snapshot-Quellen

- `src/utils/permissions/*`
- Bash-/PowerShell-Sicherheitslogik

### Ergebnis

Der Kern ist nutzbar, ohne leichtsinnig zu sein.

### Abhaengigkeit

A4

### Exit-Kriterium

Write- und Shellaktionen laufen ueber dieselbe neue Permission-Infrastruktur.

## 5.7 A6 Persistence and Resume

### Ziel

Langlauf- und Wiederaufnahmefaehigkeit herstellen.

### Aufgaben

- `persistence/sessions`
- `persistence/history`
- Resume
- Sessionlog
- Basis-Artefaktverwaltung

### Snapshot-Quellen

- Session-/History-/Resume-nahe Dateien
- `history.ts`
- session storage utilities

### Ergebnis

Ein echter Arbeitsagent statt rein fluechtiger Session.

### Abhaengigkeit

A2 und A3

### Exit-Kriterium

Eine Session kann gespeichert und wieder fortgesetzt werden.

## 6. P0-Board im Arbeitsformat

| Arbeitspaket | Zielmodul | Priorität | Abhängigkeiten | Done wenn |
|---|---|---|---|---|
| neues Repo-Gerüst | `root + src/*` | P0 | keine | Projekt startet leer |
| gemeinsame Typen | `shared/types` | P0 | Repo-Gerüst | Kernmodule kompilieren gegen neue Typen |
| Tool-Verträge | `runtime/tools/contracts` | P0 | gemeinsame Typen | Tools haben saubere Request/Result-Verträge |
| App-State | `state/app` | P0 | gemeinsame Typen | globaler Zustand initialisierbar |
| Session-State | `state/session` | P0 | gemeinsame Typen | aktive Session modellierbar |
| Agent Core | `core/agent/*` | P0 | State + Verträge | Agent läuft gegen Stub-Provider |
| Kontextsystem | `core/context/*` | P0 | Session-State | CWD/Projektkontext wird eingespeist |
| Tool Registry | `runtime/tools/registry` | P0 | Tool-Verträge | Kernwerkzeuge registrierbar |
| Tool Execution | `runtime/tools/execution` | P0 | Tool Registry | Tools werden strukturiert ausgeführt |
| Shell Bash | `runtime/tools/shell/bash` | P0 | Tool Execution | Bash-Arbeit funktioniert |
| Shell PowerShell | `runtime/tools/shell/powershell` | P0 | Tool Execution | Windows-Arbeit funktioniert |
| File Read | `runtime/tools/files/read` | P0 | Tool Execution | Dateien lesbar |
| File Write | `runtime/tools/files/write` | P0 | Tool Execution | Dateien schreibbar |
| File Edit | `runtime/tools/files/edit` | P0 | Tool Execution | gezielte Edits laufen |
| Search Grep/Glob | `runtime/tools/search/*` | P0 | Tool Execution | Sucharbeit läuft |
| Git Basis | `runtime/tools/git/*` | P0 | Tool Execution | Git-Kontext wird nutzbar |
| Permissions | `policy/permissions/*` | P0 | Kern-Tools | Toolrechte sauber getrennt |
| Session Persistenz | `persistence/sessions` | P0 | Session-State | Session speicherbar |
| History/Resume | `persistence/history` | P0 | Persistenz | Resume funktioniert |
| CLI Surface | `client/cli/*` | P1 | Agent Core | Nutzer kann real mit dem Kern arbeiten |

## 7. Reihenfolge der tatsächlichen Umsetzung

### Etappe 1

- Repo-Geruest
- Typen
- Tool-Vertraege

### Etappe 2

- App-State
- Session-State
- Core-Kontext

### Etappe 3

- Agent Core
- Stub-Provideranschluss

### Etappe 4

- Tool Registry
- Tool Execution
- File + Search

### Etappe 5

- Bash + PowerShell
- Git-Basis

### Etappe 6

- Permissions
- Persistenz
- Resume

### Etappe 7

- CLI Surface sauber auf den neuen Kern heben

## 8. Abhängigkeiten in Kurzform

```text
A0 -> A1 -> A2 -> A3 -> A4 -> A5
               \-> A6

CLI Surface hängt an A3, A4, A6
```

## 9. Risiken in Cluster A

### Risiko 1: Zu frühe Provider-Arbeit

Wenn wir vor dem Kern zu tief in Provideradapter gehen, verstopfen wir den Aufbau.

### Antwort

In Cluster A nur Stub-Providervertrag, kein voller Adapter-Neubau.

### Risiko 2: Zu grobe Übernahme aus dem Snapshot

Wir schleppen Produktreste und unsichtbare Kopplungen in den neuen Kern.

### Antwort

Nur funktional migrieren, nicht blind kopieren.

### Risiko 3: Windows wird zu spät ernst genommen

Dann entsteht wieder ein primär Unix-freundlicher Agent.

### Antwort

PowerShell ist in Cluster A schon P0.

### Risiko 4: Persistenz kommt zu spät

Dann entwickeln wir gegen Wegwerf-Sessions statt gegen reale Arbeitsabläufe.

### Antwort

Resume und Sessionpersistenz in Cluster A halten.

## 10. Definition of Done für Cluster A

`Cluster A` ist abgeschlossen, wenn:

- das neue `ProletariaLLM`-Repo existiert
- der Agentenkern startet
- Files, Shell, Search und Git lokal arbeiten
- Bash und PowerShell beide funktionieren
- Permissions wirken
- Sessions gespeichert und fortgesetzt werden
- der Kern strukturell providerunabhaengig geworden ist

## 11. Direkt anschließender nächster Schritt

Nach `Cluster A` folgt:

- `Cluster B` Provider-Abstraktion

Aber nur, wenn `Cluster A` wirklich lauffaehig ist.

