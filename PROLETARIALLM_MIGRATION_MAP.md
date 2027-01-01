# ProletariaLLM Migration Map

## 1. Zweck

Dieses Dokument uebersetzt den vorhandenen Snapshot in eine konkrete Migrationskarte fuer `ProletariaLLM v1`.

Es beantwortet:

- Welche Bestandteile wir funktional retten
- Welche wir ersetzen muessen
- Welche wir bewusst spaeter verschieben
- Welche wir streichen
- Wie wir funktionale Paritaet zum Claude-Code-Kern anstreben, ohne die Architektur zu kopieren

## 2. Strategischer Grundsatz

Das Ziel ist **funktionale Paritaet**, nicht Quelltext-Paritaet.

`ProletariaLLM` soll am Ende in seiner Kernfunktion so maechtig und effizient arbeiten koennen wie Claude Code oder manus-artige Agenten.

Das bedeutet:

- kein absichtliches Downsizing des Kerns
- keine “Lite”-Interpretation aus Angst vor Komplexitaet
- keine romantische Neuimplementierung ohne Rettung vorhandener Staerken

Gleichzeitig bedeutet es **nicht**:

- jede interne Produktkopplung uebernehmen
- jede Cloud- oder Unternehmensfunktion mitziehen
- jede Providerannahme behalten

## 3. Snapshot-Gesamturteil

Der vorhandene Snapshot ist **architektonisch wertvoll**, aber **produktseitig stark gebunden**.

### Staerken des Snapshots

- starker Session-/Query-Kern
- sehr breite Tool-Layer
- gute Permission- und Safety-Denke
- Agent-/Sub-Agent-System
- Persistenz, Resume, Tasking
- Plugin- und Skillfaehigkeit
- Bridge- und Remote-Denke

### Schwaechen des Snapshots fuer ProletariaLLM

- massive Claude/Anthropic-Kopplung
- fehlende Repo-/Build-Metadaten im vorliegenden Snapshot
- viele interne oder produktgebundene Features
- Browser/Desktop nicht als saubere lokale v1-Operatoren sichtbar
- Teile des Systems sind auf kommerzielles Produktumfeld zugeschnitten

## 4. Oberziel der Migration

Wir migrieren den Snapshot nicht als Ganzes.

Wir extrahieren daraus einen **eigenstaendigen Agentenkern**.

Dieser Kern muss:

- lokal und hybrid betreibbar sein
- provider-unabhaengig sein
- Shell, Files, Search, Git, Session und Tasking voll ernst nehmen
- Browser und Desktop als echte Runtime-Faehigkeiten bekommen
- spaeter Lern- und Recherche-Modi aufnehmen koennen

## 5. Migrationskategorien

Jeder relevante Teil wird einer von vier Kategorien zugeordnet:

- `BEHALTEN`
- `ERSETZEN`
- `SPAETER`
- `STREICHEN`

## 6. BEHALTEN

Diese Teile sind fuer `ProletariaLLM v1` zu wertvoll, um sie leichtfertig zu verlieren.

## 6.1 Agentischer Kern

### Behalten

- [QueryEngine.ts](C:/Users/Tobi1/Downloads/proletariallm/Proletariallm/src/QueryEngine.ts)
- [query.ts](C:/Users/Tobi1/Downloads/proletariallm/Proletariallm/src/query.ts)
- [Tool.ts](C:/Users/Tobi1/Downloads/proletariallm/Proletariallm/src/Tool.ts)
- [tools.ts](C:/Users/Tobi1/Downloads/proletariallm/Proletariallm/src/tools.ts)

### Warum

Das ist der eigentliche Runtime-Kern:

- Session-Loop
- Nachrichtenfluss
- Tool-Orchestrierung
- strukturierter Toolvertrag

### Migrationsziel

Nicht blind uebernehmen, aber funktional als Kern erhalten und unter neue Modulgrenzen stellen.

## 6.2 Basis-Tooling

### Behalten

- `tools/BashTool/*`
- `tools/PowerShellTool/*`
- `tools/FileReadTool/*`
- `tools/FileWriteTool/*`
- `tools/FileEditTool/*`
- `tools/GrepTool/*`
- `tools/GlobTool/*`
- `tools/Task*Tool/*`
- `services/tools/*`

### Warum

Das ist der Claude-Code-artige Arbeitskern:

- Shell
- Files
- Search
- Tasking
- strukturierte Toolausfuehrung

### Migrationsziel

Diese Toolfamilien bilden den v1-Arbeitskern von `ProletariaLLM`.

## 6.3 Permissions und Safety

### Behalten

- `utils/permissions/*`
- die Sicherheitslogik in Bash-/PowerShell-Tools

### Warum

Das Permission-System ist ein zentraler Wettbewerbsvorteil.

Wenn `ProletariaLLM` Desktop und Browser steuern soll, brauchen wir genau diese Ernsthaftigkeit.

### Migrationsziel

Permissionschicht als eigenes Modul herausziehen und provider-unabhaengig neu ankoppeln.

## 6.4 Session, Resume, Persistenz

### Behalten

- Session-/History-/Resume-nahe Teile
- taskbezogene Persistenz
- zustandsbezogene Utilities

### Warum

Ohne Resume und History verlieren wir einen grossen Teil des Claude-Code-Kerns.

### Migrationsziel

Persistenz vereinheitlichen und von Produktkopplungen loesen.

## 6.5 Agent-/Sub-Agent-Denke

### Behalten

- `tools/AgentTool/*`
- `tools/SendMessageTool/*`
- relevante Task- und Agent-Utilities

### Warum

Sub-Agentik ist kein Nice-to-have, sondern ein echter strategischer Hebel.

### Migrationsziel

Funktional erhalten, aber in `v1` nur kontrolliert freischalten.

## 7. ERSETZEN

Diese Teile sind funktional wichtig, aber in ihrer jetzigen Form fuer `ProletariaLLM` nicht tragbar.

## 7.1 Provider Layer

### Ersetzen

- [services/api/claude.ts](C:/Users/Tobi1/Downloads/proletariallm/Proletariallm/src/services/api/claude.ts)
- grosse Teile von `services/api/*`
- client-/auth-/bootstrap-/quota-nahe Logik mit Claude/Anthropic-Bezug

### Warum

Hier sitzt die tiefste Produktkopplung:

- Anthropic SDK
- Claude-spezifische Betas
- first-party assumptions
- Claude-spezifische Limits und Header

### Ersetzungspfad

Neues internes Provider-Interface:

- `provider/core`
- `provider/adapters/local`
- `provider/adapters/openai_compatible`
- spaeter `provider/adapters/anthropic_compatible`

## 7.2 Branding- und Produktkopplungen

### Ersetzen

- `constants/*` mit Claude/Anthropic-Produktannahmen
- öffentliche Bezeichnungen
- OAuth- und bootstrap-spezifische Annahmen
- `code.claude.com`-spezifische Teile

### Warum

`ProletariaLLM` darf keine Restidentitaet eines fremden Produktes bleiben.

### Ersetzungspfad

- neue Produktkonstanten
- neue Config- und Sessionpfade
- neue App-/CLI-Identity

## 7.3 Browser-/Desktop-Faehigkeiten als echte Runtime

### Ersetzen bzw. neu bauen

- Bridge-/handoff-orientierte Desktopteile
- [commands/desktop/desktop.tsx](C:/Users/Tobi1/Downloads/proletariallm/Proletariallm/src/commands/desktop/desktop.tsx) in jetziger Form
- `chrome`-/handoff-orientierte Fragmente als vollwertige v1-Strategie

### Warum

Im Snapshot sieht man eher:

- Handoff
- Bridge
- Produktintegration

aber noch keinen klaren lokalen `desktop.*`- und `browser.*`-Operator fuer `ProletariaLLM v1`.

### Ersetzungspfad

Neu bauen:

- `tools/browser/*`
- `tools/desktop/*`
- `operators/browser/*`
- `operators/desktop/*`

## 7.4 Plugin- und Marketplacebindung

### Ersetzen

- `utils/plugins/*` in der jetzigen Marketplace- und Produktform

### Warum

Die Plugin-Idee ist stark.
Die vorhandene Marketplace- und Produktkopplung ist fuer `v1` aber zu schwer und zu gebunden.

### Ersetzungspfad

In `v1` nur:

- lokales Plugin-/Skill-Verzeichnis
- einfache Lademechanik
- kein grosser Marketplace als Voraussetzung

## 8. SPAETER

Diese Dinge sind interessant und teilweise wertvoll, aber nicht notwendig, um `ProletariaLLM v1` auf Claude-Code-Kernniveau zu bringen.

## 8.1 Umfangreiche Pluginwelt

### Spaeter

- komplexe Plugin-Installationspfade
- Marktplatz
- Telemetrie fuer Plugins
- aufwendige Autoupdate-/Policy-Systeme

### Grund

Nicht v1-kritisch.

## 8.2 Komplexe Remote- und Web-Plattformteile

### Spaeter

- Remote-Control-Server
- Web-Handoffs
- quota-/overage-/subscription-nahe Features
- cloudgebundene Reviewpfade

### Grund

Nicht Teil des user-owned Kerns.

## 8.3 Sehr breite Multi-Agent-Backends

### Spaeter

- komplexe tmux/iTerm-Backends
- weitreichende Team-Orchestrierung
- aggressive Swarm-Infrastruktur

### Grund

Die Agent-Idee bleibt.
Die volle Backend-Breite muss nicht in `v1` landen.

## 8.4 Voice, Buddy, kosmetische Zusatzsysteme

### Spaeter

- `voice/*`
- `buddy/*`
- eher spielerische oder visuelle Nebensysteme

### Grund

Kein Kernnutzen fuer den ersten arbeitsfaehigen Release.

## 9. STREICHEN

Diese Teile sollten fuer `ProletariaLLM v1` nicht verfolgt werden, wenn sie keinen klaren Arbeitskernbeitrag leisten.

## 9.1 Produktnahe kommerzielle Restlogik

### Streichen

- overage-/quota-/grant-Logik
- first-party-only Wachstums- oder Monetarisierungswege
- Produkt-Referral und aehnliche Nebenlogik

### Grund

Widerspricht dem eigentlichen Vorhaben.

## 9.2 Alles, was nur interne Produktkomplexitaet reproduziert

### Streichen

- unnötige Enterprise- oder Produktreste
- telemetrielastige Pfade ohne direkten Nutzerwert

### Grund

`ProletariaLLM` braucht Faehigkeiten, nicht Ballast.

## 10. Zielarchitektur nach der Migration

Nach der ersten Migrationswelle soll `ProletariaLLM` so aussehen:

- `core/`
- `provider/`
- `tools/`
- `operators/browser/`
- `operators/desktop/`
- `state/`
- `persistence/`
- `policy/`
- `skills/`
- `plugins/local/`

Nicht alle Verzeichnisse muessen sofort exakt so heissen, aber die Modultrennung muss funktional so sein.

## 11. Anspruch: Claude-Code-Paritaet

Dein Anspruch, **moeglichst keine grossen Abstriche** gegenueber Claude Code zu machen, ist aus meiner Sicht technisch richtig.

Das bedeutet fuer die Migration:

### Muss erhalten bleiben

- stateful session loop
- shell/file/search/git power
- gutes permission system
- resume/history
- toolchains ueber mehrere Schritte
- echte Sub-Agent-Perspektive
- gutes Kontextmanagement

### Muss zusaetzlich aufgebaut werden

- provider sovereignty
- lokaler Betrieb
- echte lokale Browser-/Desktop-Operatoren

### Darf nicht passieren

- “wir machen erstmal eine abgespeckte Agenten-CLI”
- “Desktop/Browsing spaeter vielleicht”
- “lokal nur als Demo”

Das waere genau der technische Nachteil, den du vermeiden willst.

## 12. Bildungsmodus

Der `Bildungsmodus` passt sehr gut in `ProletariaLLM`, aber **nicht als Kern der Runtime**.

### Empfehlung

Als **modus- oder skillbasierte Schicht** planen:

- Erklaermodus
- Textaufschluesselung
- didaktischer Dialogmodus
- Lernpfade
- Glossare
- Lesebegleitung

### Architekturplatz

- `skills/education/*`
- spaeter `modes/education/*`

### Warum nicht im Kern

Weil der Runtime-Kern arbeits- und handlungsfaehig bleiben muss.

## 13. OSINT-Modus

Ein `OSINT-Modus` ist als spaetere Spezialschicht fuer `ProletariaLLM` mitzudenken.

### Status

Die genaue Ausformung dieses Moduls wird bewusst offengelassen und nicht im `v1`-Kern vorweggenommen.

### Architekturplatz

- spaeter `modes/osint/*`
- gekoppelt mit `browser.*`, `webfetch`, `search`, `memory`, `anti-ki`

## 14. Migrationswellen

## Welle 1: Kern retten

Umfasst:

- Query/Tool-Kern
- File/Shell/Search/Git
- Permissions
- Persistenz

### Ergebnis

Ein arbeitsfaehiger Agentenkern.

## Welle 2: Provider loesen

Umfasst:

- neuer Provider Layer
- lokale und externe Adapter
- Capability-Matrix

### Ergebnis

Eigenstaendige Runtime statt Claude-Bindung.

## Welle 3: Browser/Desktop neu aufbauen

Umfasst:

- Browser Operator
- Desktop Operator
- Evaluation

### Ergebnis

Browser- und Desktopsteuerung auf dem Niveau vergleichbarer Agentensysteme.

## Welle 4: Modus- und Stack-Erweiterung

Umfasst:

- Bildungsmodus
- OSINT-Modus
- spaeter Anti-KI- und Koordinationsdienst-Anschluss

## 15. Erste technische Migrationsbefehle

Die unmittelbare Folge dieser Karte ist:

1. `core` identifizieren und isolieren
2. `provider` neu spezifizieren
3. `tools` fuer v1 filtern
4. `desktop/browser` als neue Operator-Module planen
5. alte Produktkopplungen systematisch entfernen

## 16. Harte Entscheidungen

### Entscheidung A

Wir bauen **kein abgespecktes Agentensystem**.

### Entscheidung B

Wir behalten den Claude-Code-Kern funktional, aber nicht die Claude-Kette technisch.

### Entscheidung C

Desktop- und Browsersteuerung sind kein spaeteres Luxusfeature, sondern Teil des angestrebten Gleichstands.

### Entscheidung D

Bildungsmodus und OSINT-Modus sind wichtige spaetere oder parallele Schichten, aber sie duerfen den `v1`-Kern nicht zerfransen.

## 17. Nächster Schritt nach dieser Karte

Die naechste richtige Arbeit ist:

`ein konkretes Modul-zu-Modul-Migrationsboard`

also eine Tabelle oder Datei mit:

- Snapshot-Modul
- Zielmodul in ProletariaLLM
- Kategorie
- Prioritaet
- Abhaengigkeiten
- Migrationsnotizen
