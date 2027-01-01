# Proletaria Masterplan

## 1. Ausgangspunkt

`Proletaria` ist das Dachprojekt: mehrere Werkzeuge, die lokal laufen, offen erweiterbar sind und sich ergaenzen.

- `ProletariaLLM` fuehrt Arbeit am Rechner aus.
- `Anti-KI` analysiert Texte und Quellen.
- Ein Koordinationsdienst setzt Prioritaeten und verteilt Aufgaben.

## 2. Leitlinie

### 2.1 Kernthese

Agentische Werkzeuge sollen auf dem eigenen Rechner laufen, auf bezahlbarer Hardware und unter Kontrolle der Person, die sie nutzt.

### 2.2 Was vermieden wird

- Bindung an einen einzelnen Anbieter
- Automation, die sich nicht nachvollziehen laesst
- Cloud als Voraussetzung

### 2.3 Zielvorstellung

- lokale und hybride Agentensysteme
- transparente, kontrollierbare Automation
- offene Erweiterbarkeit
- brauchbar auf normaler Hardware

## 3. Systemkarte

### 3.1 Dachsystem

`Proletaria` ist das Dach.

Darunter liegen drei primaere Schichten:

1. `ProletariaLLM`
2. `Anti-KI`
3. Koordinationsdienst

### 3.2 Rollenverteilung

#### ProletariaLLM

Operative Exekutions- und Arbeitskraftschicht.

Zustaendig fuer:

- Code-Agentik
- Desktop-Agentik
- Browser-Agentik
- Dateisystem, Shell, Git, Automatisierung
- lokale Wissensarbeit
- Tool-Orchestrierung
- agentische Ausfuehrung von Tasks

#### Anti-KI

Analyseschicht.

Zustaendig fuer:

- Textanalyse
- Einordnung von Quellen und Themen
- Wissensgraphen, RAG, semantische Suche
- strategische Aufbereitung von Information fuer Menschen und Agenten

#### Koordinationsdienst

Koordinations- und Rueckkopplungsschicht.

Zustaendig fuer:

- Priorisierung
- Lagebild
- Ressourcenallokation
- Eskalation
- mehrstufige Planung
- Rueckmeldeschleifen zwischen lokalen Agenten, Analyse und Strategie

## 4. Nicht verhandelbare Prinzipien

### 4.1 Local-first

Die Kernfunktionalitaet muss lokal nutzbar sein.

Cloud darf die Leistungsfaehigkeit erhoehen, aber nie Voraussetzung fuer Basishandlungsfaehigkeit sein.

### 4.2 Provider-Unabhaengigkeit

Kein einzelner Modellanbieter darf unersetzlich werden.

Unterstuetzt werden sollen:

- lokale Modelle
- OpenAI-kompatible APIs
- Anthropic-kompatible APIs
- spaeter weitere Adapter

### 4.3 Tool-first statt Model-worship

Die Staerke des Systems soll aus Architektur, Tooling, Evaluation, Kontext und Orchestrierung kommen, nicht nur aus dem groessten Modell.

### 4.4 Transparenz

Wichtige Aktionen muessen sichtbar, protokolliert und pruefbar sein.

### 4.5 Rueckholbarkeit

Der Nutzer muss jederzeit:

- stoppen
- bestaetigen
- uebersteuern
- Regeln aendern
- Speicher loeschen
- Automationen pausieren

### 4.6 Consumer-Hardware-Respekt

Das System soll ernsthaft auf normaler Hardware funktionieren.

Praxisziel:

- brauchbar auf Windows-Laptops
- brauchbar mit Mittelklasse-GPU
- brauchbar auch CPU-only in reduziertem Modus

### 4.7 Erweiterbarkeit

Skills, Plugins, Tools, Policies und Workflows muessen veraenderbar und dokumentierbar bleiben.

## 5. Zielbild fuer ProletariaLLM

## 5.1 Produktdefinition

`ProletariaLLM` ist eine lokale, provider-unabhaengige, tool-zentrierte Agenten-Runtime fuer Code, Desktop, Browser und Wissensarbeit.

## 5.2 Zielniveau

Mittelfristig soll `ProletariaLLM` in seiner Domäne aehnlich maechtig wirken wie:

- Claude Code
- Manus-artige Agentensysteme

Nicht als Kopie, sondern als eigenes, lokales System.

## 5.3 Kernfaehigkeiten

### Kern A: Code-Agent

- Shell ausfuehren
- Dateien lesen, schreiben, editieren
- Grep, Glob, Git, Diffs
- Projektkontext erfassen
- Tests ausfuehren
- Build-/Run-Loops
- laengere Refactors in mehreren Schritten

### Kern B: Desktop-Agent

- Anwendungen oeffnen
- Fenster fokussieren
- Dateimanager bedienen
- Shortcuts senden
- Eingaben machen
- Ergebnisse beobachten

### Kern C: Browser-Agent

- Seiten oeffnen
- Inhalte extrahieren
- Formulare ausfuellen
- Navigation ausfuehren
- DOM lesen
- Screenshots
- Downloads
- anschliessende Re-Evaluation

### Kern D: Wissens- und Kontext-Agent

- Dateien und Notizen kontextualisieren
- Sessionzustand halten
- Aufgabenverlauf verstehen
- Zwischenziele merken
- Ergebnisse komprimieren

### Kern E: Evaluations-Agentik

- pruefen ob Aktionen erfolgreich waren
- bei Fehlern adaptieren
- Zielerreichung gegen Sollzustand messen
- sich selbst korrigieren

## 6. Was den Claude-Code-Kern wirklich ausmacht

Fuer `ProletariaLLM` ist entscheidend, den funktionalen Kern und nicht nur die Oberflaeche zu behalten.

Dieser Kern besteht aus:

1. zustandsbehafteter Session-Loop
2. schnelles Tooling fuer Shell, Dateien, Suche
3. gutes Permission-System
4. Projekt- und Arbeitsverzeichnisbewusstsein
5. Streaming mit fruehem Fortschritt
6. persistente History und Resume
7. gute Dateiauswahl statt blindem Vollkontext
8. mehrstufige Tool-Schleifen
9. kontrollierte Sub-Agentik
10. reproduzierbare Arbeitsablaeufe

## 7. Architektur von ProletariaLLM

### 7.1 Schichtenmodell

#### 1. Agent Core

Zustaendig fuer:

- Turn-Loop
- Systemprompting
- Planen
- Tool-Auswahl
- Resultatverarbeitung
- Re-Evaluation

#### 2. Provider Layer

Zustaendig fuer:

- Modelladapter
- Streaming
- Tool-call-Normalisierung
- Thinking/Reasoning-Modi
- JSON-/Structured-Output-Modi
- Fallbacks

#### 3. Tool Runtime

Zustaendig fuer:

- Shell
- Filesystem
- Git
- Search
- Tasks
- Skills
- Plugins
- Session-Speicher

#### 4. Desktop Control Layer

Zustaendig fuer:

- Fenstersteuerung
- Dateimanagersteuerung
- Tastatur/Maus-Aktionen
- App-Fokus
- visuelle Rueckmeldungen

#### 5. Browser Control Layer

Zustaendig fuer:

- Browsernavigation
- DOM
- Form-Aktionen
- Seiteninspektion
- Screenshots
- Downloads

#### 6. Context Layer

Zustaendig fuer:

- Repo-Kontext
- Datei- und Sessionkontext
- aktive Apps und Fenster
- offene Browser-Kontexte
- Taskstatus
- Artefakte

#### 7. Evaluation Layer

Zustaendig fuer:

- Erfolgskontrolle
- Soll-Ist-Abgleich
- Fehlerbehandlung
- Wiederholung oder Kurskorrektur

#### 8. Safety and Policy Layer

Zustaendig fuer:

- Permissions
- gefaehrliche Aktionen
- Nutzerbestaetigungen
- Richtlinien
- Auditing

### 7.2 Capability Matrix

Jedes Modellbackend braucht beschriebene Faehigkeiten:

- `supports_tools`
- `supports_streaming`
- `supports_json`
- `supports_reasoning`
- `supports_vision`
- `supports_long_context`
- `supports_parallel_tool_use`
- `supports_computer_use`
- `latency_profile`
- `cost_profile`
- `locality`

Diese Matrix darf nicht implizit im Code versteckt sein.

## 8. Provider-Strategie

### 8.1 Ziel

`ProletariaLLM` muss lokal, cloudbasiert und hybrid laufen koennen.

### 8.2 Modi

#### Local-only

- fuer Privatsphaere
- fuer kostenarmen Betrieb
- fuer Offline-Basishandlungsfaehigkeit

#### Cloud-only

- fuer hohe Reasoning-Qualitaet
- fuer schwierige Tasks
- fuer lange Tool-Ketten

#### Hybrid

- lokal fuer Routine
- cloud fuer schwere Schritte
- fallback bei Ressourcenmangel

### 8.3 Abstraktion

Einheitliche Provider-Schnittstelle:

- Eingabe normalisieren
- Ausgabestream normalisieren
- Toolcalls normalisieren
- Fehlerklassen normalisieren
- Capabilities bereitstellen

## 9. Desktop- und Browser-Autonomie

### 9.1 Ziel

`ProletariaLLM` soll nicht nur Code verstehen, sondern echte digitale Umgebungen bedienen koennen.

### 9.2 Desktop-Toolfamilien

- `window.*`
- `desktop.*`
- `filesystem.*`
- `shell.*`
- `process.*`

### 9.3 Browser-Toolfamilien

- `browser.open`
- `browser.read`
- `browser.extract`
- `browser.click`
- `browser.type`
- `browser.download`
- `browser.screenshot`
- `browser.evaluate`

### 9.4 Visuelle Beobachtung

Fuer robuste Autonomie braucht das System:

- Screenshots
- OCR oder DOM-basierte Extraktion
- Sichtbarkeitspruefung
- Zustandserkennung nach Aktionen

### 9.5 Evaluationsschleife

Jede kritische Aktion folgt dem Muster:

1. Ziel interpretieren
2. Aktion planen
3. Tool ausfuehren
4. neuen Zustand lesen
5. Erfolg pruefen
6. korrigieren oder abschliessen

## 10. Sicherheitsmodell

Wenn ein Agent Desktop und Browser steuern kann, ist das Permission-Modell existenziell.

### 10.1 Berechtigungsebenen

- Lesen
- Suchen
- Schreiben/Editieren
- Shell-Ausfuehrung
- Browser-Aktion
- Desktop-Eingabe
- Systemkritische Aktion

### 10.2 Modi

- `manual`
- `semi-auto`
- `trusted-workspace`
- `dangerous`

### 10.3 Schutzmechanismen

- Vorschau vor kritischen Aktionen
- Blocklisten fuer destructive patterns
- Laufprotokoll
- Session-Not-Aus
- Aufgabenbudget
- Rate Limits

## 11. Relationship zu Anti-KI und zum Koordinationsdienst

## 11.1 Anti-KI Schnittstelle

`ProletariaLLM` sollte spaeter an `Anti-KI` delegieren koennen fuer:

- Quellenanalyse
- Themenuebersicht
- semantische Kontextanreicherung
- Quellenpruefung

Richtung der Daten:

- `ProletariaLLM -> Anti-KI`: Fragestellung, Artefakte, Web- und Dokumentkontext
- `Anti-KI -> ProletariaLLM`: strukturierte Lagebilder, Labels, Warnungen, Priorisierungen

## 11.2 Schnittstelle zum Koordinationsdienst

`ProletariaLLM` sollte spaeter an den Koordinationsdienst angeschlossen werden fuer:

- Priorisierungen
- Ressourcensteuerung
- Eskalationen
- Aufgabenverteilung
- strategische Zielsysteme
- Monitoring

Richtung der Daten:

- `ProletariaLLM -> Koordinationsdienst`: Taskstatus, Engpaesse, Misserfolge, Kosten, Auslastung
- `Koordinationsdienst -> ProletariaLLM`: Prioritaeten, Policies, Ziele

## 12. Repo-Strategie

### 12.1 Dachstruktur

Empfohlenes Zukunftsbild:

```text
proletaria/
  docs/
  proletariallm/
  anti-ki/
  coordination/
  shared-protocols/
  shared-schemas/
  ops/
```

### 12.2 Kurzfristig

Kurzfristig darf die Entwicklung in getrennten Repos bleiben.

Wichtig ist nur:

- gemeinsame Benennung
- gemeinsame Schnittstellen
- gemeinsame Prinzipien

## 13. ProletariaLLM v1

### 13.1 Zweck von v1

`v1` soll kein Maximalprodukt sein.

`v1` muss beweisen, dass eine user-owned Agenten-Runtime auf normaler Hardware:

- lokal arbeitet
- Dateien und Shell beherrscht
- Browser und Desktop sinnvoll steuert
- kontrolliert autonom handeln kann
- provider-unabhaengig laeuft

### 13.2 Nicht verhandelbare v1-Funktionen

- Session-Loop
- Shell Tool
- Read Tool
- Edit Tool
- Write Tool
- Search Tool
- Task-/Todo-System
- Permission-System
- Persistente History
- Resume
- Streaming-Antworten
- Browser-Basissteuerung
- Desktop-Basissteuerung
- Erfolgskontrolle nach Aktionen
- lokaler und externer Providerbetrieb

### 13.3 Bewusst spaeter

- komplexer Plugin-Marktplatz
- ambitionierte Multi-User-Koordination
- breite Mobile-Oberflaechen
- sehr viele Spezialskills
- riesige Cloud-Integrationen

## 14. Technische Streams

### Stream A: Core Runtime

- Query loop
- message handling
- tool orchestration
- session state
- persistence

### Stream B: Provider Layer

- Adapter
- capability matrix
- config
- fallback routing

### Stream C: Tooling

- shell
- files
- git
- search
- tasks

### Stream D: Desktop + Browser

- Windows desktop control
- browser integration
- screenshot/vision
- reevaluation loop

### Stream E: Safety

- permission modes
- audit logs
- dangerous action filters

### Stream F: UX

- fast startup
- good terminal UI
- progress reporting
- recovery

### Stream G: Integration

- Anti-KI hooks
- Koordinationsdienst hooks
- shared schemas

## 15. Umsetzungsphasen

### Phase 0: Strategische Konsolidierung

Ziel:

- Vision festziehen
- Begriffe vereinheitlichen
- Scope definieren
- Architekturgrundsatz festschreiben

Ergebnis:

- Masterplan
- Namenssystem

### Phase 1: Runtime retten

Ziel:

- Core-Loop lauffaehig
- Basis-Tools stabil
- lokale Sessions nutzbar

Ergebnis:

- fruehes CLI/desktop-faehiges Kernsystem

### Phase 2: Provider-Unabhaengigkeit

Ziel:

- Claude/Anthropic-spezifische Abhaengigkeit aufloesen
- Adapter einfuehren

Ergebnis:

- lokaler und externer Betrieb

### Phase 3: Desktop- und Browser-Agentik

Ziel:

- echte Computer-Use-Faehigkeit
- Beobachtung plus Re-Evaluation

Ergebnis:

- operativ brauchbarer persoenlicher Agent

### Phase 4: Robuste Evaluation

Ziel:

- Aktionen pruefen
- Fehlversuche erkennen
- adaptive Wiederholung

Ergebnis:

- deutlich hoehere Zuverlaessigkeit

### Phase 5: Integration in den Proletaria-Stack

Ziel:

- Anti-KI und den Koordinationsdienst anschliessen
- gemeinsame Daten- und Eventprotokolle

Ergebnis:

- ein koordiniertes Gesamtsystem

## 16. Risiken

### 16.1 Zerfaserung

Zu viele Richtungen gleichzeitig.

Antwort:

- klare Phasen
- klare Definition von v1

### 16.2 Modellromantik

Zu starke Fixierung auf einzelne Modelle.

Antwort:

- capability matrix
- provider abstraction

### 16.3 Ueberladung von ProletariaLLM

Alles in ein Repo stopfen.

Antwort:

- klare Rollentrennung zu Anti-KI und zum Koordinationsdienst

### 16.4 Unsichere Desktop-Autonomie

Zu frueh zu viel Computerkontrolle.

Antwort:

- abgestufte Permissions
- Audit
- Reevaluation

### 16.5 Hardwareengpaesse

Lokale Modelle sind nicht immer stark genug.

Antwort:

- hybrid routing
- local-first plus cloud optional

## 17. Erfolgskriterien

### 17.1 Fuer ProletariaLLM

- kann echte Arbeitsaufgaben am Desktop erledigen
- kann groessere Codeaufgaben in mehreren Schritten bearbeiten
- kann Browseraufgaben mit Kontrolle und Rueckmeldung erledigen
- laeuft lokal sinnvoll
- kann auch mit externem Provider deutlich skaliert werden

### 17.2 Fuer den Proletaria-Stack

- `ProletariaLLM` liefert Ausfuehrung
- `Anti-KI` liefert Analyse
- der Koordinationsdienst verteilt die Arbeit
- zusammen entsteht mehr als die Summe der Teile

## 18. Sofortige naechste Schritte

1. `Proletaria` als Dachbegriff festziehen
2. Technische Verfassung aus diesem Plan ableiten
3. `ProletariaLLM v1` konkret zuschneiden
4. vorhandenen Snapshot in `behalten`, `ersetzen`, `streichen`, `spaeter` einteilen
5. Provider-Layer spezifizieren
6. Browser-/Desktop-Tooling fuer Windows konkret planen

## 19. Arbeitsregel fuer das Projekt

Wir bauen nicht einfach einen Chatbot.

Wir bauen ein lokales Arbeitswerkzeug, das den Nutzern gehoert.

Jede technische Entscheidung wird daran gemessen, ob sie:

- Handlungsfaehigkeit vergroessert
- Abhaengigkeit reduziert
- Transparenz erhoeht
- Kontrolle beim Nutzer laesst
- auf normaler Hardware nutzbar bleibt

