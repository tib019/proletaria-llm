# Firma: begehbares Büro für Agenten, mit Übersicht

Stand 28.12.2026, geprüft gegen `main` (f420400). Entwurf aus dem Gespräch mit Tobi, freigegeben mit der Vorgabe: läuft lokal und kostenlos.
Ablage im Repo: `docs/superpowers/specs/2026-12-28-firma-design.md`

## Worum es geht

Ein neuer Bereich in ProletarLLM, in dem Tobi als Chef eine Firma aus Agenten führt.

**Von Tobi vorgegeben**

- Der Aufbau der Firma wird per Prompt eingerichtet oder ganz generiert, zum Beispiel als Coding-Agentur.
- Jedes Projekt kann einen eigenen, getrennten Workspace bekommen, in dem Agenten daran arbeiten.
- Büroansicht: selbst herumlaufen, einzelnen Agenten Anweisungen geben, über die Schulter blicken.
- Agenten einstellen, und feuern, wenn sie schlecht arbeiten.
- Läuft vollständig lokal und kostenlos: keine gemietete GPU, keine Cloud-Modelle.
- Übersicht als Mindmap: alle Agenten in einem Netz, wer mit wem woran arbeitet.

Alles Weitere sind Vorschläge und als solche änderbar.

## Beispiel

> „Richte mir eine Coding-Agentur ein. Ein Raum für Stuur mit zwei Entwicklern und einem Tester, einer für ProletarLLM mit einem Entwickler. Dazu ein Besprechungsraum, alles in Backstein.“

Tobi sieht eine Vorschau mit Räumen, Teams und Projektordnern, bestätigt und steht im Büro. Später genügt „Bau einen Raum für die Website an“, der Rest bleibt stehen.

## Was es im Code schon gibt

| Vorhanden | Stelle | Nutzen für die Firma |
|---|---|---|
| Live-Schritte je Agent | `UiHub.startJob`, `AgentRunSink` | Bildschirm am Schreibtisch |
| Anzeige eines Agentenlaufs | `ui/Jobs.tsx` (`JobDetail`) | Schulterblick, unverändert nutzbar |
| Rollen als Markdown-Dateien | `agents/*.md`, `runSubagent` in `core/app/runtime.ts` | Stellenbeschreibung |
| Umsetzen, prüfen, begutachten, committen | `core/plan/runner.ts` | Ablauf jedes Auftrags |
| Agent mit anderem Arbeitsordner | `runPlanAgent` (`cwd: job.repo`) | Grundlage für Workspaces |
| Bekannte Projektordner | `~/.proletaria/app.json` | Auswahl der Projekte |

**Was fehlt**

- **Dauerhafte Agenten.** `runSubagent` startet mit leerem Kontext und endet mit einem Bericht.
- **Mehrere Projekte gleichzeitig.** Das Programm hält genau eine Laufzeit und einen Hub für einen Ordner; ein Projektwechsel ersetzt beides (`client/desktop/app.ts`). Die Firma braucht eine Ebene darüber.
- **Getrennte Arbeitskopien.** Der Plan-Modus arbeitet direkt im Repo.
- **Eine gemeinsame Warteschlange.** `UiHub` erlaubt einen Auftrag und eine offene Rückfrage zur selben Zeit.

## Ansätze

**Büroansicht**

1. **Three.js in der vorhandenen Oberfläche (empfohlen).** Gleiche Daten, gleiche Verbindung, ein Programm. Schlichtere Grafik.
2. **Unreal Engine.** Sieht besser aus, braucht aber ein zweites Programm mit eigener Anbindung und konkurriert mit dem Modell um die 16 GB Grafikspeicher.
3. **Fertiges Projekt anbinden**, zum Beispiel My Virtual Office. Schneller Start, aber Einrichten per Prompt, Personalakte und lokale Laufzeit müssten in fremden Code. Lizenz und Eignung sind nicht geprüft.

**Einrichten per Prompt**

1. **Das Modell schreibt einen Bauplan als JSON, der Code baut daraus das Büro (empfohlen).** Prüfbar, änderbar, wiederholbar.
2. **Das Modell schreibt 3D-Code.** Freier, aber fehleranfällig, und fremder Code liefe in der Oberfläche.

## Aufbau

### Firma und Bauplan

- Liegt in `~/.proletaria/firma/firma.json`, weil sie mehrere Projekte umfasst.
- Das Modell legt fest: Räume, Zweck, Teams, Stellen, Stil. **Koordinaten rechnet der Code aus**, damit nichts ineinandersteht.

```json
{
  "name": "Coding-Agentur",
  "stil": "backstein",
  "raeume": [
    {
      "id": "stuur",
      "name": "Stuur",
      "art": "workspace",
      "projekt": "<bekannter Projektordner>",
      "stellen": [
        { "rolle": "entwickler", "anzahl": 2 },
        { "rolle": "tester", "anzahl": 1 }
      ]
    },
    { "id": "besprechung", "name": "Besprechung", "art": "gemeinschaft" }
  ]
}
```

- `art`, `stil` und Möbel kommen aus einer festen Liste. Ungültige Baupläne gehen mit der Fehlermeldung einmal ans Modell zurück, danach an Tobi.
- Projektordner müssen in `app.json` stehen. Unbekannte wählt Tobi in der Vorschau aus, das Modell erfindet keine Pfade.
- Ein Projekt pro Workspace ist der Normalfall. Mehrere Räume für ein Projekt sind erlaubt, zum Beispiel Frontend und Backend.
- Jede Änderung per Prompt zeigt vorher, was dazukommt und was wegfällt. Fällt ein Raum mit Agenten oder offener Arbeit weg, fragt das Programm, wohin damit.

### Agenten

Je Agent ein Ordner unter `~/.proletaria/firma/agenten/<id>/`:

- `rolle.md`: Stellenbeschreibung im Format von `agents/*.md`, also mit erlaubten Werkzeugen.
- `notizen.md`: Gedächtnis, höchstens etwa 1.500 Tokens. Der Agent aktualisiert es nach jedem Auftrag und bekommt es beim nächsten mit.
- `akte.jsonl`: ein Eintrag je Auftrag mit Ergebnis, Zahl der Nachbesserungen, Dauer und Einwänden des Prüfers.

Jeder Auftrag beginnt mit frischem Kontext plus Rolle und Notizen. So bleibt das 64k-Fenster frei.

### Workspaces

- Jeder Agent, der Code ändert, bekommt einen `git worktree` mit eigenem Branch `firma/<agent>/<auftrag>`, abgelegt unter `~/.proletaria/firma/workspaces/`.
- Dateiwerkzeuge gelten nur innerhalb dieses Ordners. Bash bleibt unter den bestehenden Rechten und dem Guard; ein Worktree allein ist keine Sandbox.
- Abhängigkeiten wie `node_modules` fehlen in einem neuen Worktree. Je Projekt gibt es deshalb einen Einrichtungsbefehl, den Tobi einmal bestätigt.
- Bestandene Arbeit wird im Branch committet. In den Hauptbranch kommt sie erst nach Tobis Abnahme. Bei Konflikten geht der Auftrag zurück an den Agenten. Gepusht wird nichts.

### Warteschlange

- Wie viele Agenten gleichzeitig rechnen, ist eine Einstellung („Plätze“). Die Warteschlange gilt für die ganze Firma und füllt freie Plätze.
- **Mit Ollama: 1 Platz.** Ollama führt Qwen 3.8 als Architektur `qwen35` und lässt dafür keine parallelen Anfragen zu, egal was `OLLAMA_NUM_PARALLEL` sagt.
- **Mit llama.cpp: Ziel 2 Plätze.** Siehe „Zwei Plätze“.
- Gewechselt wird **zwischen Aufträgen**, nicht nach jedem Schritt. Sonst müsste das Modell bei jedem Wechsel den langen Verlauf neu einlesen.
- Tobi kann Aufträge vorziehen und anhalten.
- Zustände: `frei`, `wartet`, `arbeitet`, `prüft`, `braucht dich`, `zur Abnahme`, `gescheitert`.
- Der normale Agent-Chat nutzt dieselbe Warteschlange und hat Vorrang, sobald der laufende Auftrag fertig oder angehalten ist.
- Nach einem Neustart sind Aufträge noch da. Ein unterbrochener steht auf „angehalten“ und startet nicht von selbst.

### Zwei Plätze

- Dasselbe 27B läuft über `llama-server` statt über Ollama. Der teilt sein Kontextfenster auf die Plätze auf: aus einmal 64k werden zweimal 32k. Die Gewichte liegen nur einmal im Speicher, der Bedarf bleibt ähnlich.
- Start: `llama-server -m <Qwen3.8-27B-Q3.gguf> -ngl 999 -fa on -ctk q8_0 -ctv q8_0 -c 65536 -np 2 --jinja --port 8080`. Vorher das Modell in Ollama entladen. `contextTokens` steht dann auf 32768.
- Ob es sich lohnt, entscheidet eine Messung auf Tobis RX 9070 XT (`scripts/plaetze-messen.ts`). Ein zweiter Platz bleibt nur, wenn beide zusammen mindestens 20 % mehr Tokens pro Sekunde schaffen. Messwerte mit AMD liegen nicht vor.
- Reichen 32k für einen Auftrag nicht, läuft er allein mit 64k. Das ist ein Neustart des Servers, also gesammelt, nicht je Auftrag.
- Prüfbefehle wie Tests und Typprüfung laufen auf der CPU und belegen kein Modell. In dieser Zeit rechnet der andere Agent mit voller Geschwindigkeit.
- Mehrere Agenten im selben Projekt arbeiten in getrennten Worktrees. Abgenommen wird nacheinander.
- Rückfragen können von beiden zugleich kommen. Jede gehört fest zu ihrem Auftrag, Anhalten trifft nur den gewählten Agenten.

### Ablauf eines Auftrags

1. Tobi spricht einen Agenten an oder gibt den Auftrag an einen Raum. Dann geht er an die erste freie passende Stelle.
2. Der Agent arbeitet im Workspace, danach laufen die Prüfbefehle des Projekts.
3. Ein Prüfer sieht sich die Änderung an. Gibt es im Team einen Tester, übernimmt er das, sonst der eingebaute Prüfer. Niemand prüft die eigene Arbeit.
4. Höchstens zwei Nachbesserungen, wie im Plan-Modus. Danach Status „gescheitert“ und Eintrag in die Akte.
5. Tobi sieht den Diff und nimmt ab oder schickt zurück.

Pläne (`# T01 – Titel`) lassen sich einem Raum geben. Die Aufgaben laufen in Reihenfolge.

### Einstellen und feuern

- **Einstellen:** per Satz („Ich brauche jemanden für Tests“) oder am leeren Schreibtisch. Das Modell schlägt Name und Rolle vor, Tobi bestätigt.
- **Akte:** zeigt Aufträge, Bestandsquote, Nachbesserungen und typische Einwände. Unter fünf Aufträgen steht dort „zu wenig Daten“ statt einer Quote.
- **Feuern:** immer Tobis Entscheidung, mit Rückfrage. Offene Arbeit wird übergeben oder verworfen, die Akte kommt ins Archiv.
- **Nachfolger:** Alle Agenten nutzen dasselbe Modell. Besser wird es nur über Rolle, Werkzeuge und Notizen. Darum schlägt das Programm aus den Einwänden der Akte eine geänderte Stellenbeschreibung vor.

### Trainingsdaten

- Tobi will später ein eigenes 27B trainieren. Bestandene Aufträge werden dafür als Verläufe gesammelt, lokal in `~/.proletaria/training/`.
- Gespeichert wird nur, was Prüfungen und Prüfer bestanden hat. Verläufe mit erkannten Zugangsdaten fallen heraus, je Projekt ist das Sammeln abschaltbar.
- Eigene Testaufgaben für den Vergleich mit dem normalen 27B kommen nie ins Training. Projekt und Commit stehen deshalb in jeder Zeile.

### Büroansicht

- Ich-Perspektive, WASD und Maus. Nah am Schreibtisch: `E` ansprechen, `F` über die Schulter, `Tab` Übersicht, `Esc` gibt die Maus frei.
- Der Monitor im Raum zeigt Status und aktuelle Datei. Der Schulterblick öffnet das vollständige Live-Protokoll als normale, lesbare Fläche.
- Zustände sieht man von Weitem: tippt, wartet, hebt die Hand („braucht dich“), Mappe auf dem Tisch („zur Abnahme“).
- Einfache Formen, keine Echtzeitschatten, höchstens 30 Bilder pro Sekunde. Ist die Ansicht nicht sichtbar, steht sie still.

### Übersicht

- Mitte: Firma. Darum Räume, dann Agenten, dann ihr aktueller Auftrag.
- Linien zwischen Agenten: „prüft“ und „übergeben an“. Sie entstehen aus echten Aufträgen.
- Feste Anordnung, damit alles an seinem Platz bleibt. Klick auf einen Agenten öffnet Protokoll, Akte und „Zum Schreibtisch“.
- Alles, was im Büro geht, geht auch hier.

```
              [Entwickler 1]--- Login-Seite
             /      | prüft
   [Stuur]--+  [Tester]
   /         \
[Firma]       [Entwickler 2]--- wartet
   \
   [ProletarLLM]---[Entwickler 3]--- Trust-Abfrage
```

## Reihenfolge

| Stufe | Inhalt | Abnahme |
|---|---|---|
| **1 · Betrieb** | Bauplan per Prompt, Agenten, Workspaces, Warteschlange, Akte, einfache Liste | Zwei Projekte, je ein Auftrag. Beide laufen nacheinander durch und landen nach Abnahme im richtigen Repo |
| **2 · Übersicht** | Mindmap mit Live-Zuständen und Bedienung | Auf einen Blick erkennbar, wer woran arbeitet; einstellen und feuern ohne Umweg |
| **3 · Zwei Plätze** | llama.cpp als Modellserver, zwei Agenten zugleich | Messung bestanden; zwei Aufträge in zwei Projekten laufen gleichzeitig, ohne sich zu stören |
| **4 · Büro** | 3D-Ansicht auf denselben Daten | Firma per Prompt bauen, hinlaufen, Auftrag geben, über die Schulter sehen |

Jede Stufe bekommt einen eigenen Plan und ist für sich nutzbar. In Stufe 1 gehören zwei ADRs: „Firma als Ebene über den Projekten“ und „Plätze und eigener Prozess je Auftrag, Wechsel zwischen Aufträgen“.

## Nicht dabei

- Cloud-Modelle und gemietete GPUs
- Automatisches Feuern
- Automatisches Mergen oder Pushen
- Mehrspieler, Sprache, frei generierte 3D-Modelle

**Gescheitert wäre es,** wenn das Büro hübsch aussieht, die Zustände darin aber gespielt sind. Alles Sichtbare kommt aus echten Ereignissen.

## Prüfung

- Tests mit Stub-Anbieter: ungültiger Bauplan, unbekannter Ordner, Schreiben außerhalb des Workspace, zwei Aufträge gleichzeitig, Neustart mitten im Auftrag, Umgebungswerte zweier Projekte, Feuern mit offener Arbeit, Merge-Konflikt.
- Mit echtem Modell: zehn verschiedene Einrichtungs-Prompts. Mindestens neun ergeben spätestens nach einer Korrektur einen gültigen Bauplan.
- Grafikspeicher in Stufe 4: Bei offener Büroansicht muss `ollama ps` weiter 100 % GPU zeigen. ADR-007 lässt dafür wenig Luft, deshalb zuerst mit einem leeren Raum messen.
- Läufe mit lokalem Modell erst nach Tobis Ja, weil sie die GPU belegen.

## Vertrauen und Umgebungswerte

- Jedes Projekt läuft durch die vorhandene Vertrauensabfrage (`core/app/trust.ts`, ADR-006). Ohne Ja bleibt der Raum geschlossen. Ändert ein Agent im Workspace Projekteinstellungen, Hooks oder MCP-Server, gelten sie dort nicht, bis Tobi sie abgenommen hat.
- Umgebungswerte eines Projekts landen heute in `process.env` und gelten damit für das ganze Programm. Zwei offene Projekte würden sich vermischen. Deshalb läuft jeder Auftrag in einem eigenen Prozess mit den Umgebungswerten seines Projekts. Das gilt auch bei einem Platz, damit es nur einen Weg gibt.
