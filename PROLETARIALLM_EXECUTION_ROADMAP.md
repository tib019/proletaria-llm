# ProletariaLLM Execution Roadmap

## 1. Zweck

Dieses Dokument beschreibt die konkrete Umsetzungsreihenfolge fuer `ProletariaLLM`.

Es definiert:

- Phasen
- Milestones
- Abhaengigkeiten
- Risiken
- Exit-Kriterien
- Priorisierungslogik

Das Ziel ist nicht maximale Vollstaendigkeit auf dem Papier, sondern ein belastbarer Bauplan.

## 2. Grundsatz der Roadmap

`ProletariaLLM` wird nicht als “Feature-Haufen” gebaut.

Es wird in dieser Reihenfolge gebaut:

1. Lauffaehiger Kern
2. Provider-Unabhaengigkeit
3. Robuste Tool-Runtime
4. Browser-/Desktop-Handlungsfaehigkeit
5. Evaluation und Zuverlaessigkeit
6. Erst danach breitere Oekosystemfunktionen

## 3. Strategische Prioritaetsregeln

### Regel 1

Nichts hat Prioritaet ueber einen funktionierenden Agenten-Loop mit Filesystem, Shell und Suchtools.

### Regel 2

Provider-Unabhaengigkeit kommt vor Spezialfeatures.

### Regel 3

Desktop- und Browsersteuerung ohne Evaluation ist nicht akzeptabel.

### Regel 4

Features, die nur mit einem sehr starken Cloudmodell funktionieren, duerfen niemals die Grundarchitektur bestimmen.

### Regel 5

Bevor neue Breite hinzukommt, muss der bestehende Kern reproduzierbar funktionieren.

## 4. Gesamtbild der Phasen

Die Roadmap ist in neun Phasen gegliedert:

1. `Phase 0` Strategische Konsolidierung
2. `Phase 1` Codebase-Forensik und Architektur-Mapping
3. `Phase 2` Minimal lauffaehiger Kern
4. `Phase 3` Provider-Abstraktion und Hybridbetrieb
5. `Phase 4` Robuste Tool Runtime
6. `Phase 5` Browser-Agentik v1
7. `Phase 6` Desktop-Agentik v1
8. `Phase 7` Evaluation, Recovery, Stabilisierung
9. `Phase 8` v1 Release Readiness

Spaeter:

10. `Phase 9+` Post-v1 Ausbau in Richtung Anti-KI und Koordinationsdienst-Anbindung

## 5. Phase 0: Strategische Konsolidierung

### Ziel

Das Projekt inhaltlich und architektonisch festziehen, bevor Codeentscheidungen getroffen werden.

### Status

Bereits weitgehend erledigt durch:

- Masterplan
- v1 Scope
- Architecture Constitution

### Deliverables

- inhaltlicher und technischer Grundrahmen
- gemeinsame Begriffe
- klare Produktrolle von `ProletariaLLM`

### Exit-Kriterium

Es ist klar, was `ProletariaLLM` ist und was nicht.

## 6. Phase 1: Codebase-Forensik und Architektur-Mapping

### Ziel

Den vorhandenen Snapshot funktional einordnen.

### Kernfrage

Welche Teile des vorhandenen Systems retten wir fuer `ProletariaLLM`, welche ersetzen wir, welche verschieben wir, welche streichen wir?

### Arbeitspakete

- bestehende Module inventarisieren
- Module auf Architekturverfassung abbilden
- Anbieterabhaengigkeiten markieren
- “behalten / ersetzen / spaeter / streichen” erstellen
- kritische fehlende Build-/Repo-Metadaten identifizieren

### Milestones

#### M1.1 Modul-Inventar abgeschlossen

- Kernmodule identifiziert
- Einstiegspunkte bekannt

#### M1.2 Abhaengigkeitskarte abgeschlossen

- Anbieter- und Produktkopplungen markiert
- Build-Luecken dokumentiert

#### M1.3 Rettungsplan abgeschlossen

- Liste mit `behalten`, `ersetzen`, `spaeter`, `streichen`

### Abhaengigkeiten

- Scope-Dokument
- Architecture Constitution

### Risiken

- Snapshot ist unvollstaendig
- Buildsystem fehlt
- versteckte interne Abhaengigkeiten sind gross

### Gegenmassnahmen

- funktional statt dateiorganisatorisch denken
- zuerst die Runtime retten, nicht die Vollstaendigkeit

### Exit-Kriterium

Wir koennen klar sagen, welche Bestandteile in den `v1`-Kern wandern.

## 7. Phase 2: Minimal lauffaehiger Kern

### Ziel

Ein fruehes `ProletariaLLM` starten koennen, das echte Kernarbeit leistet.

### Muss-Funktionen in dieser Phase

- Session starten
- Eingaben verarbeiten
- Modell ansprechen
- Shell/File/Search/Git-Basiswerkzeuge ausfuehren
- Tool-Ergebnisse in den Loop zurueckfuehren
- Session speichern

### Arbeitspakete

- minimales Projektgeruest aufsetzen
- Session State definieren
- Agent Core aufbauen oder extrahieren
- Basis-Tool Runtime anbinden
- Persistence minimal nutzbar machen
- CLI/Terminal-UI fuer v1-Kern lauffaehig machen

### Milestones

#### M2.1 Startbarer Kern

- `ProletariaLLM` startet
- nimmt Eingaben an
- antwortet ueber einen Provider

#### M2.2 Toolfaehiger Kern

- Files lesen
- Shell ausfuehren
- Suche nutzen
- Ergebnisse in weiteren Schritten verwenden

#### M2.3 Session-Persistenz

- Session wird gespeichert
- Resume ist moeglich

### Abhaengigkeiten

- Ergebnisse aus Phase 1

### Risiken

- zu viel aus dem Ursystem gleichzeitig uebernehmen
- REPL-/Loop-Logik zu frueh aufsplitten

### Gegenmassnahmen

- zuerst funktional kleinsten Agenten-Kern herstellen

### Exit-Kriterium

Ein Nutzer kann mit dem System echte Repo- und Terminalarbeit machen.

## 8. Phase 3: Provider-Abstraktion und Hybridbetrieb

### Ziel

`ProletariaLLM` von einem einzelnen Anbieter loesen.

### Muss-Funktionen in dieser Phase

- gemeinsames internes Providerinterface
- mindestens ein lokaler Adapter
- mindestens ein externer Adapter
- Capability-Matrix produktiv nutzen

### Arbeitspakete

- Providervertrag definieren
- Request-/Response-Normalisierung
- Toolcall-Normalisierung
- Streaming normalisieren
- Modellkonfiguration auslagern
- Capability Registry implementieren

### Milestones

#### M3.1 Provider Interface live

- Agent Core spricht nur noch mit internem Providervertrag

#### M3.2 Lokaler Provider live

- lokaler Modellserver funktioniert fuer Basissessions

#### M3.3 Externer Provider live

- externer API-Provider funktioniert ueber denselben Vertrag

#### M3.4 Hybridbetrieb

- Nutzer kann Provider gezielt wechseln

### Abhaengigkeiten

- minimal funktionsfaehiger Kern aus Phase 2

### Risiken

- implizite Modellannahmen bleiben im Core
- lokales Modell ist qualitativ deutlich schwaecher

### Gegenmassnahmen

- Capability-Matrix ernsthaft anwenden
- Quality degradation akzeptieren, Architektur nicht verfaelschen

### Exit-Kriterium

Der Kern laeuft lokal und extern ueber denselben internen Vertrag.

## 9. Phase 4: Robuste Tool Runtime

### Ziel

Tool-Nutzung so stabil machen, dass `ProletariaLLM` als Arbeitsagent taugt.

### Muss-Funktionen in dieser Phase

- saubere Toolvertraege
- strukturierte Ergebnisse
- Fehlerklassifikation
- Progress Reporting
- Permissionschicht fuer kritische Toolfamilien

### Arbeitspakete

- Toolschemas standardisieren
- Ergebnisformat vereinheitlichen
- Shell-/Filesystem-/Search-/Git-Tools haerten
- Task-/Todo-Funktionen definieren
- Auditgrundlagen schaffen

### Milestones

#### M4.1 Vereinheitlichte Tool-Vertraege

- alle Kern-Tools geben strukturierte Resultate zurueck

#### M4.2 Permissions live

- Lese-, Schreib-, Shell- und Systemaktionen sauber getrennt

#### M4.3 Tool-Stabilitaet

- der Agent kann laengere Arbeitsketten ohne chaotische Resultate ausfuehren

### Abhaengigkeiten

- Provider Layer stabil genug

### Risiken

- Tool-Wildwuchs
- unstrukturierte Outputs
- zu viel implizite UI-Sonderbehandlung

### Gegenmassnahmen

- jedes Tool an Verfassung messen

### Exit-Kriterium

Die Tool Runtime ist fuer reale Code- und Dateiarbeit verlaesslich genug.

## 10. Phase 5: Browser-Agentik v1

### Ziel

`ProletariaLLM` kann im Browser handlungsfaehig arbeiten.

### Muss-Funktionen in dieser Phase

- Seite oeffnen
- Seite lesen
- klicken
- tippen
- Navigation erkennen
- Erfolg der Aktion pruefen

### Arbeitspakete

- Browser Operator anbinden
- Browsertools als erste Klasse integrieren
- DOM oder Snapshot-Rueckmeldungen definieren
- Browseraktionen in Permissionmodell einbauen
- einfache Browser-Evaluation implementieren

### Milestones

#### M5.1 Browser Read

- Seiteninhalt gezielt lesen und strukturieren

#### M5.2 Browser Act

- einfache Interaktionen funktionieren

#### M5.3 Browser Evaluate

- der Agent kann pruefen, ob die Aktion geklappt hat

### Abhaengigkeiten

- Tool Runtime robust
- Permissionschicht aktiv

### Risiken

- Browserautomation nur scheinbar robust
- visuelle Probleme oder dynamische UIs

### Gegenmassnahmen

- DOM-first wenn moeglich
- Snapshot/Observation nicht als Nebengedanke behandeln

### Exit-Kriterium

Der Agent kann einfache Web-Arbeit mit brauchbarer Verifikation erledigen.

## 11. Phase 6: Desktop-Agentik v1

### Ziel

`ProletariaLLM` kann auf dem Desktop ueber Browser und Terminal hinaus eingreifen.

### Muss-Funktionen in dieser Phase

- Fenster/App fokussieren
- Grundinteraktionen senden
- Dateimanager-Basisaktionen
- Erfolg oder Scheitern beobachten

### Arbeitspakete

- Desktop Operator fuer Windows definieren
- Fenster- und Fokuslogik anbinden
- Input-Tools einbauen
- Screenshot-/State-Rueckmeldung integrieren
- Desktop-Aktionen in Safety-Layer aufnehmen

### Milestones

#### M6.1 App-Fokus und Fenstersteuerung

- Anwendungen adressierbar

#### M6.2 Basisinteraktion

- Tasten, Eingaben, einfache Klicks

#### M6.3 Desktop-Evaluation

- Agent kann den sichtbaren oder adressierbaren Zustand pruefen

### Abhaengigkeiten

- Browser Agentik
- Permissionmodell
- Tool Runtime

### Risiken

- OS-nahe Aktionen werden zu fragil
- Accessibility oder Screenshot-Ebene fehlt

### Gegenmassnahmen

- v1 auf wenige robuste Desktop-Primitive begrenzen

### Exit-Kriterium

Der Agent kann einfache Desktopabläufe kontrolliert ausführen.

## 12. Phase 7: Evaluation, Recovery, Stabilisierung

### Ziel

Aus einem toolfaehigen Agenten einen robusten Arbeitsagenten machen.

### Muss-Funktionen in dieser Phase

- Soll-Ist-Abgleich
- Fehlerklassifikation
- Alternativpfade
- Wiederholung bei Fehlschlag
- keine falschen Erfolgsmeldungen

### Arbeitspakete

- Evaluation Result Model durchziehen
- Recoverystrategien definieren
- Abschlusskriterien je Toolfamilie festlegen
- Retry-Logik und Failover einbauen
- Stabilisierungstests auf typische Aufgaben machen

### Milestones

#### M7.1 Evaluationslogik live

- nach kritischen Aktionen wird systematisch geprueft

#### M7.2 Recoverypfade live

- Fehlschlaege fuehren nicht mehr sofort ins Aus

#### M7.3 Stabilisierung

- typische Arbeitsablaeufe sind reproduzierbar

### Abhaengigkeiten

- Browser-/Desktop-Rueckmeldungen
- strukturierte Toolresultate

### Risiken

- zu viel Heuristik ohne klare Kriterien
- “AI vibes” statt reproduzierbarer Kontrolle

### Gegenmassnahmen

- beobachtbare postconditions definieren

### Exit-Kriterium

`ProletariaLLM` ist nicht nur faehig, sondern verlaesslich genug fuer wiederholte Nutzung.

## 13. Phase 8: v1 Release Readiness

### Ziel

`ProletariaLLM v1` in einen Zustand bringen, in dem wir ihn als ersten echten Release vertreten koennen.

### Arbeitspakete

- Dokumentation fuer Nutzer
- Konfigurationsschema
- Defaultmodi
- Performance-Pruefungen auf normaler Hardware
- Smoke-Tests fuer Kernflows
- Release-Artefakte und Buildweg

### Milestones

#### M8.1 Release Candidate

- Kernfunktionen dokumentiert
- Build reproduzierbar

#### M8.2 Hardware Reality Check

- lokaler Betrieb auf Zielhardware ausreichend brauchbar

#### M8.3 v1 Release

- Scope-Ziele nachweisbar erreicht

### Abhaengigkeiten

- Stabilisierung aus Phase 7

### Risiken

- Scope creep kurz vor Release
- unklare Defaults

### Gegenmassnahmen

- Scope einfrieren
- nur P0/P1-Fixes

### Exit-Kriterium

Wir koennen `v1` veroeffentlichen, ohne seine Versprechen zu verraten.

## 14. Phase 9+: Post-v1 Ausbau

Diese Phase ist bewusst nicht Teil von `v1`, aber schon jetzt sichtbar.

### Ausbaupfade

- robustere Sub-Agenten
- tiefere Browser- und Desktopagentik
- bessere lokale Modellstrategien
- staerkere Memory- und Wissensarbeit
- Integration in `Anti-KI`
- Integration in einen Koordinationsdienst
- spaeter Team- und koordinierte Modi

## 15. Cross-Cutting Streams

Bestimmte Streams laufen durch fast alle Phasen.

### Stream A: Architekturdisziplin

- Providerkopplung verhindern
- Modulgrenzen schuetzen
- Toolvertraege einhalten

### Stream B: Beobachtbarkeit

- Logs
- Progress
- Audit
- Fehlertransparenz

### Stream C: Consumer-Hardware-Optimierung

- Startup
- Latenz
- lokale Modelle
- Ressourcenverbrauch

### Stream D: Windows-Praxis

- Shell
- Pfade
- Desktopintegration
- Browser-/App-Steuerung unter Windows

### Stream E: Projektgrundsaetze

- local-first verteidigen
- Lock-in vermeiden
- Kontrolle beim Nutzer halten

## 16. Milestone-Landkarte

## Milestone Set A: Kern

- `A1` Startbarer Agentenkern
- `A2` Toolfaehiger Agent
- `A3` Resume und Persistenz

## Milestone Set B: Unabhaengigkeit

- `B1` Provider Layer
- `B2` lokaler Provider
- `B3` externer Provider
- `B4` Hybridbetrieb

## Milestone Set C: Umweltinteraktion

- `C1` Browser Read
- `C2` Browser Act
- `C3` Desktop Focus/Input
- `C4` Umwelt-Evaluation

## Milestone Set D: Zuverlaessigkeit

- `D1` Evaluation live
- `D2` Recovery live
- `D3` reproduzierbare Kernflows

## Milestone Set E: Release

- `E1` Release Candidate
- `E2` Zielhardware bestanden
- `E3` v1 Release

## 17. Abhaengigkeitsgraph in Kurzform

```text
Phase 1 -> Phase 2 -> Phase 3 -> Phase 4 -> Phase 5 -> Phase 6 -> Phase 7 -> Phase 8

Phase 2 benoetigt Phase 1
Phase 3 benoetigt Phase 2
Phase 4 benoetigt 2 und 3
Phase 5 benoetigt 4
Phase 6 benoetigt 4 und 5 teilweise
Phase 7 benoetigt 4, 5, 6
Phase 8 benoetigt 7
```

## 18. Risikoregister

## 18.1 Technische Risiken

### R1 Unvollstaendiger Snapshot

- Gefahr: wir retten Luftschloesser statt echten Code
- Antwort: Phase 1 ernst nehmen

### R2 Provider-Hardcoding

- Gefahr: Architektur wird wieder versteckt gebunden
- Antwort: Phase 3 priorisieren

### R3 Instabile Browser-/Desktop-Automation

- Gefahr: beeindruckende Demos, aber keine reale Zuverlaessigkeit
- Antwort: Evaluation und Beobachtung als Pflicht

### R4 Lokale Modelle zu schwach

- Gefahr: Enttaeuschung ueber lokale Nutzbarkeit
- Antwort: Hybridmodus und klare Erwartungssteuerung

### R5 Tool-Wildwuchs

- Gefahr: zu viele Sonderfaelle, keine Vertraege
- Antwort: Tool Runtime standardisieren

## 18.2 Organisatorische Risiken

### R6 Scope Creep

- Gefahr: zu viele technische und visuelle Nebenprojekte gleichzeitig
- Antwort: v1 Scope hart schuetzen

### R7 Motivationsspruenge statt Phasenarbeit

- Gefahr: staendig neue Ideen, wenig Abschluss
- Antwort: Milestones mit Exit-Kriterien

### R8 Ueberfrachtung mit Gesamtsystemdenken

- Gefahr: Ziele fuer `Anti-KI` und den Koordinationsdienst fressen den Agentenkern
- Antwort: `ProletariaLLM` als Exekutionsschicht sauber halten

## 19. Priorisierung von P0, P1, P2

### P0

Ohne diese Punkte gibt es kein `v1`:

- startbarer Kern
- Tool Runtime
- Provider-Abstraktion
- lokaler und externer Betrieb
- Browser-/Desktop-Basis
- Evaluation
- Persistenz

### P1

Wichtig fuer Nutzbarkeit, aber nicht Blocker fuer den ersten Release:

- bessere UX
- bessere Logs
- feinere Permissionmodi
- bessere lokale Modelloptimierung

### P2

Spaeter oder optional:

- breitere Pluginwelt
- ausgedehnte Sub-Agentik
- weitergehende Koordinationsfunktionen

## 20. Arbeitsmodus fuer jede Phase

Jede Phase wird in derselben internen Logik bearbeitet:

1. Zielbild klarmachen
2. Architekturvertrag ableiten
3. minimalen funktionalen Weg bestimmen
4. Risiken vorher markieren
5. kleine testbare Milestones bauen
6. Exit-Kriterium pruefen
7. erst dann zur naechsten Phase gehen

## 21. Definition von Fortschritt

Fortschritt bedeutet nicht:

- mehr Dateien
- mehr Features
- mehr Visionstexte

Fortschritt bedeutet:

- ein neuer belastbarer Faehigkeitsblock funktioniert
- eine neue Abhaengigkeit wurde aufgeloest
- eine reale Arbeitsaufgabe ist besser erledigbar
- eine Risikoquelle wurde technisch verkleinert

## 22. Verbindlicher naechster Schritt

Der naechste konkrete Schritt nach dieser Roadmap ist:

`Phase 1 vollziehen`

also:

- vorhandenen Snapshot analysieren
- Module klassifizieren
- `behalten / ersetzen / spaeter / streichen` erstellen
- die erste echte Migrationskarte fuer `ProletariaLLM v1` schreiben

