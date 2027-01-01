# ProletariaLLM Cluster B Preparation

## 1. Zweck

Dieses Dokument bereitet `Cluster B` als naechsten echten Bauabschnitt vor.

`Cluster B` ist der Schritt von:

- vorhandenem Providergeruest

zu:

- real nutzbarer Provider-Unabhaengigkeit im Alltag

## 2. Rolle von Cluster B

`Cluster A` hat den Kern bewiesen.

`Cluster B` muss jetzt beweisen, dass `ProletariaLLM` nicht in einer Stub-Architektur steckenbleibt, sondern wirklich:

- lokal
- extern
- hybrid

ueber denselben internen Vertrag laufen kann.

Das ist strategisch zentral, weil Provider-Unabhaengigkeit nicht Dekoration ist, sondern Teil der Grundidee von `Proletaria`.

## 3. Status beim Einstieg in Cluster B

Bereits vorhanden:

- internes Providerinterface
- `stub-local`
- `openai-compatible`
- Tool-Schema-Weitergabe
- CLI-Provider-Overrides
- Probe-Modus
- Config- und Resume-Migration

Noch nicht vorhanden:

- echter erfolgreicher lokaler Modelllauf
- Modelllisten-/Capability-Auswertung im Alltag
- bessere Providerfehlerdiagnose
- saubere Streamingunterstuetzung
- Routinglogik fuer mehrere reale Provider

## 4. Zielbild von Cluster B

Am Ende von `Cluster B` soll `ProletariaLLM` koennen:

1. lokalen Modellserver ansprechen
2. externen OpenAI-kompatiblen Endpoint ansprechen
3. Anbieter per CLI und Config umschalten
4. Providerstatus sauber pruefen
5. Modell-/Providerfehler sauber melden
6. Capability-Matrix produktiv nutzen
7. spaeteren Hybridbetrieb vorbereiten

## 5. Cluster-B-Arbeitspakete

## 5.1 B1 Real Provider Connectivity

### Ziel

Echten Modellpfad statt Stub-Nutzung produktiv machen.

### Aufgaben

- `Ollama` lokal anbinden und pruefen
- lokalen Probe-Check haerten
- echten Completion-/Toollauf gegen lokales Modell testen

### Exit-Kriterium

Mindestens ein echter lokaler Modelllauf funktioniert.

## 5.2 B2 Provider Diagnostics

### Ziel

Providerfehler nicht mehr als blosses `fetch failed` sehen.

### Aufgaben

- bessere Fehlermeldungen
- Base-URL-/Auth-/Netzwerk-/Timeout-Klassen unterscheiden
- Probe-Resultate verbessern

### Exit-Kriterium

Fehlschlaege sind fuer den Nutzer konkret lesbar.

## 5.3 B3 Capability Matrix Live

### Ziel

Providerfaehigkeiten muessen den Agenten wirklich beeinflussen.

### Aufgaben

- Toolfaehigkeit pro Provider auswerten
- Streamingfaehigkeit markieren
- Long-context-/reasoning-/locality-Infos durchziehen
- ggf. Toolnutzung bei unpassenden Providern abschalten oder anpassen

### Exit-Kriterium

Der Agent verhaelt sich providerabhaengig bewusst, nicht zufaellig.

## 5.4 B4 External Endpoint Readiness

### Ziel

Externer API-Pfad nutzbar machen.

### Aufgaben

- OpenAI-kompatiblen Cloud-Pfad testen
- Authpfade pruefen
- Modellwahl sauber aus CLI/Config steuern

### Exit-Kriterium

Mindestens ein externer kompatibler Endpoint funktioniert.

## 5.5 B5 Hybrid Readiness

### Ziel

Architektur fuer spaeteres Routing vorbereiten.

### Aufgaben

- klares internes Routingmodell skizzieren
- lokale Default-Strategie
- Cloud-Fallback-Strategie
- spaeteres Task-/Capability-basiertes Routing vorbereiten

### Exit-Kriterium

Hybridbetrieb ist als konkreter naechster Ausbauschritt vorbereitet.

## 6. Prioritaetsreihenfolge in Cluster B

1. `B1` lokaler echter Modelllauf
2. `B2` bessere Providerdiagnostik
3. `B3` Capability-Matrix live
4. `B4` externer Endpoint
5. `B5` Hybrid-Readiness

## 7. Was wir dafuer praktisch brauchen

## 7.1 Pflicht

- `Ollama`
- lokales Modell, bevorzugt `qwen2.5-coder:7b`

## 7.2 Sehr sinnvoll

- `DeepSeek`-API-Zugang fuer spaeteren externen Test

## 7.3 Noch nicht sofort noetig

- Browseroperator
- Desktopoperator
- weitere Orchestrierungssoftware

Die gehoeren in spaetere Cluster, nicht in den B-Kern.

## 8. Konkrete naechste Aufgabenliste fuer Cluster B

## Task 1

CLI und README auf echten Ollama-Workflow ausrichten.

## Task 2

Probe-Ausgabe verbessern:

- URL
- Authstatus
- Modelle gefunden / keine Modelle
- HTTP-Status

## Task 3

echten einmaligen Modelllauf mit:

- `--provider openai-compatible`
- `--model ...`
- `--base-url ...`

## Task 4

Capability-Matrix im Laufpfad erzwingen:

- wenn keine Tools unterstuetzt werden, Toolnutzung markieren oder anpassen

## Task 5

späteren Hybridrouter als Design-Stub vorbereiten.

## 9. Risiken in Cluster B

## Risiko 1

Lokales Modell ist funktional erreichbar, aber qualitativ zu schwach.

### Antwort

Architektur nicht verbiegen, sondern spaeter Hybridmodus ernsthaft bauen.

## Risiko 2

OpenAI-kompatibel ist in der Praxis nicht bei jedem Anbieter gleich.

### Antwort

Adapter als Familie denken, nicht als monolithische Endloesung.

## Risiko 3

Zu frueh zu viele Provider gleichzeitig.

### Antwort

Erst `Ollama`, dann ein externer Pfad, dann Routing.

## 10. Definition of Done fuer Cluster B

`Cluster B` ist abgeschlossen, wenn:

- ein lokaler echter Modelllauf funktioniert
- ein externer kompatibler Pfad funktioniert
- CLI und Config Provider sauber umschalten koennen
- Provider-Checks und Fehlerbilder brauchbar sind
- Capability-Matrix wirklich im Laufpfad verwendet wird

## 11. Empfohlener direkter Startpunkt

Sobald die noetige Software installiert ist:

1. `Ollama` starten
2. `qwen2.5-coder:7b` lokal ziehen
3. `--probe-provider` gegen `openai-compatible`
4. echten `--once`-Lauf fahren
5. danach Fehlerbild und Capability-Matrix haerten
