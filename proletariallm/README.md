# ProletariaLLM: Anleitung

Das Programm im Ordner `proletariallm/`: ein lokaler Agent, unabhängig vom Modellanbieter (TypeScript, Bun, React).
Einen Überblick über das Projekt gibt die [README im Hauptordner](../README.md).

**Inhalt:** [Kurzstart](#kurzstart) · [Oberfläche](#oberfläche-im-browser) · [Firma](#firma-räume-mit-dauerhaften-agenten) · [Pläne](#pläne-mit-subagenten-abarbeiten) · [Design](#webseiten-apps-canvas-und-logos-entwerfen) · [Skills und Plugins](#skills-und-plugins-aus-claude-code) · [Web und GitHub](#web-und-github) · [Lokales Modell](#mit-lokalem-modell) · [Kontextfenster](#kontextfenster) · [CLI](#cli)

## Was vorhanden ist

- Agent mit REPL, Einmal-Modus und Oberfläche, bis zu 100 Durchläufe je Auftrag, Streaming (SSE)
- Anbieter: `openai-compatible` (llama.cpp, Ollama, entfernte APIs) und `stub-local` (nur zum Testen)
- Werkzeuge nach dem Vorbild von Claude Code: bash, read, write, edit, multi_edit, notebook_edit,
  glob, grep, ls, web_fetch, web_search, todo_write, task (Subagenten), ask_user, skill, MCP
- Hooks, Skills, Subagenten, Slash-Befehle, Plugins und MCP im Format von Claude Code
- Rechte je Argument (`bash(git push:*)`, `edit(/etc/**)`) und ein Schutz vor gefährlichen Befehlen
- Firma: Räume mit dauerhaften Agenten, Aufträge und Pläne mit Abnahme
- Sitzungen in `.proletaria/` im Arbeitsordner, jederzeit fortsetzbar

Alle Werkzeuge: [`docs/assistant/TOOLS.md`](../docs/assistant/TOOLS.md)

## Kurzstart

```bash
cd proletaria-llm/proletariallm
bun install
bun run dev
```

Ohne weitere Angaben läuft der Test-Provider `stub-local` (keine echte KI).

## Windows: Startbefehl `proletaria`

`bin/proletaria.cmd` startet die Runtime im **aktuellen Ordner** und bei Bedarf den Modellserver. Einstellungen,
die überall gelten sollen, stehen in `~/.proletaria/settings.json`:

```json
{
  "provider": "openai-compatible",
  "baseUrl": "http://localhost:8090/v1",
  "model": "qwen4",
  "contextTokens": 65536,
  "reasoning": "off"
}
```

Dazu gehört `modelServer`, der Startbefehl für das Modell, siehe [Qwen4 einrichten](#qwen4-einrichten).

## Oberfläche im Browser

```powershell
proletaria --ui
```

Öffnet Chat, Rückfragen, geänderte Dateien, Aufgaben, frühere Sitzungen und Einstellungen im Browser, für den Ordner,
in dem du den Befehl startest. Chats stehen links nach Projekt und Branch; über „…“ benennst du sie um oder löschst sie.
Das Plus neben dem Eingabefeld hängt Dateien und Ordner an, importiert GitHub-Issues (mit `gh`) und wechselt den Berechtigungsmodus. `Strg+K` oder `/` im leeren Eingabefeld sucht in Befehlen, Skills und Sitzungen.
Seite neu laden ist jederzeit möglich, auch während der Agent arbeitet. Beenden mit `Strg+C` im Terminal.

Bilder und Screenshots fügst du mit `Strg+V` ein, ziehst sie auf das Eingabefeld oder wählst sie über den Bildknopf:
bis zu vier je Nachricht, als PNG, JPEG, WebP oder GIF (davon das erste Einzelbild). Im Terminal reicht der Pfad, etwa
„Was steht in seite.png?“. Das Modell muss Bilder verstehen; kann es das nicht, steht es am Eingabefeld.

Der Server ist nur auf diesem Rechner erreichbar (127.0.0.1) und verlangt den Schlüssel aus der Startadresse. Er gilt
bis zum Beenden. `BROWSER=none` verhindert, dass sich der Browser von selbst öffnet.

### Als Programm (exe)

```powershell
bun run --cwd proletariallm build:exe    # im Repo-Ordner; ergibt proletariallm\dist\ProletariaLLM.exe
```

Doppelklick startet Agent, Oberfläche und bei Bedarf den Modellserver zusammen und öffnet ein eigenes Fenster. Beim ersten Mal
wählst du den Projektordner, danach öffnet sich der letzte; wechseln geht oben links. Ist das Fenster zu, endet das
Programm nach etwa zehn Sekunden. Ist der Ordner schon offen, bringt ein weiterer Doppelklick nur ein zweites Fenster dazu.
Bringt ein Ordner eigene Hooks, MCP-Server, Rechte oder einen gespeicherten Stand mit, fragt das Programm vor dem ersten
Öffnen, ob du ihm vertraust, und wieder, wenn sich daran etwas ändert. Im Terminal und mit `--ui` ist es genauso; ohne
Terminal (Skripte) bricht der Start ab, bis du den Ordner einmal mit `--trust` freigibst. `llama-server` und das Modell müssen installiert sein, sie stecken nicht in der exe.

## Firma: Räume mit dauerhaften Agenten

Nur im Programm (exe), nicht mit `--ui` und nicht im Terminal. Im Bereich „Firma“ beschreibst du, was du brauchst, etwa
„Ein Raum für mein Projekt mit zwei Entwicklern und einem Tester“. Das Modell macht einen Vorschlag, übernommen wird er erst,
wenn du zustimmst. Zur Auswahl stehen die Projektordner, die du schon einmal geöffnet hast.

1. **Befehle festlegen:** Je Projekt trägst du ein, was einmal in jedem neuen Workspace läuft (etwa `bun install`) und was nach
   jeder Umsetzung geprüft wird (etwa `bun test`). Diese Befehle laufen ohne weitere Rückfrage mit deinen Rechten.
2. **Auftrag geben:** an den Raum oder an eine Person. Gearbeitet wird in einem eigenen Git-Worktree, ausgehend vom letzten Commit.
   Dein Arbeitsstand bleibt unberührt.
3. **Abnehmen:** Du siehst Bericht und Änderungen und nimmst ab, gibst mit einer Rückmeldung zurück oder verwirfst.
   Erst die Abnahme bringt die Commits in dein Projekt. Gepusht wird nie.

**Fertigen Plan geben:** Ein Raum übernimmt auch einen ganzen Plan aus dem Projekt (Aufbau wie unter [Pläne](#pläne-mit-subagenten-abarbeiten)).
Du siehst vorher Aufgaben und Prüfbefehle, danach am Auftrag den Stand, zum Beispiel „3 von 9 · T04“. Ein Plan ist ein Auftrag mit einer Abnahme,
jede Aufgabe ergibt einen eigenen Commit. Hält er an, kannst du die Plandatei korrigieren und beim Zurückgeben die neue Fassung verwenden;
Erledigtes läuft nicht noch einmal. Grundlage: [ADR-012](../docs/assistant/adr/ADR-012-plan-als-ein-auftrag.md).

**Plan im Raum aufteilen:** Schreibe unter die Überschrift jeder Aufgabe, worauf sie aufbaut, und gib den Plan an den Raum statt an eine Person:

```markdown
# T03 – Suche

Braucht: T01
```

`Braucht: nichts` heißt: kann sofort beginnen. Mehrere Aufgaben trennst du mit Komma. Was nicht voneinander abhängt, bauen mehrere Personen
zugleich, jede im eigenen Ordner. Das Ergebnis wird laufend zusammengeführt und geprüft, du nimmst einmal alles ab. Jede Aufgabe braucht eine
eigene Commit-Nachricht. Vertragen sich deine Tests nicht miteinander, etwa wegen eines festen Ports, schalte beim Projekt
„Prüfungen nur einzeln“ ein. Schneller wird ein Plan dadurch auf einer einzelnen Grafikkarte kaum, weil sich alle deren Leistung teilen. Messung und Grundlage: [ADR-014](../docs/assistant/adr/ADR-014-plan-geteilt-im-raum.md).

Ohne weitere Einstellung arbeitet immer nur eine Person, weil sich alle eine Grafikkarte teilen. Die übrigen Aufträge warten.
Mit `"firmaSlots": 2` (höchstens 4) in `~/.proletaria/settings.json` arbeiten mehrere zugleich. Das geht nur mit llama.cpp und `-np 2`,
`contextTokens` ist dann das Fenster je Platz. Danach das Programm neu starten. Jede Person führt ein Notizbuch und eine Akte.
Unter „Einstellen“ kommen Leute dazu, unter „Umbauen“ änderst du die Räume. Gespeichert wird alles in `~/.proletaria/firma/`.

## Skills und Plugins aus Claude Code

Unter „Einstellungen → Erweiterungen“ lädst du ein Plugin oder einen Skill als ZIP, Ordner oder `SKILL.md` hoch. Bringt ein
Plugin eigene Programme mit (Hooks, MCP-Server), zeigt die Vorschau jeden Befehl; sie starten nur, wenn du es ankreuzt.

`~/.proletaria/settings.json` kann vorhandene Plugin-Ordner einbinden, ohne sie zu kopieren:

```json
{
  "pluginDirs": ["~/.claude/plugins/cache/ecc/ecc"],
  "pinnedSkills": ["mein-skill"],
  "trustedPlugins": []
}
```

- `pluginDirs`: ein Plugin oder ein Ordner voller Plugins. Geladen werden Skills, Agenten und Befehle.
- `trustedPlugins`: nur für diese starten auch **Hooks und MCP-Server**, denn beide führen Programme aus.
- Hooks laufen in bash, unter Windows über Git Bash. Fehlt Git, springt PowerShell ein; bash-Hooks scheitern dann.
  PowerShell-Hooks rufst du mit `powershell -Command …` auf. Scheitert ein Hook, steht das im Verlauf.
- `pinnedSkills`: stehen immer im System-Prompt. Bei vielen Skills sind die übrigen nicht gelistet, sondern
  per `skill(query=…)` auffindbar und werden passend zur Eingabe vorgeschlagen.
- `skillDirs`: einzelne Skill-Ordner ohne Plugin.
- In der REPL: `/skills <stichwort>` sucht, `/<skill> <auftrag>` wendet einen Skill direkt an.

## Web und GitHub

```bash
echo "SEARXNG_SECRET=$(openssl rand -hex 32)" > docker/searxng/.env
docker compose -f docker/searxng/docker-compose.yml up -d
```

- `web_search` nutzt diese lokale SearXNG-Instanz (nur auf `127.0.0.1:8888`). Suchbegriffe gehen an öffentliche Suchmaschinen.
- `web_fetch` öffnet ohne Nachfrage nur Adressen aus deiner Eingabe, aus Suchtreffern oder von gelesenen Seiten. Vom Modell
  zusammengesetzte Adressen und Ziele im eigenen Netz brauchen eine Bestätigung, damit eine manipulierte Seite keine Daten abziehen kann.
- `github` liest mit dem angemeldeten `gh`-Konto und kann nichts ändern.

## Pläne mit Subagenten abarbeiten

```bash
proletaria --plan PLAN.md                # alle offenen Aufgaben
proletaria --plan PLAN.md --tasks T04-T06
```

Verläufe bestandener Aufgaben landen als Trainingsdaten in `~/.proletaria/training/verlaeufe.jsonl` (nur auf diesem Rechner,
Verläufe mit erkannten Zugangsdaten werden übersprungen). Abschalten je Projekt: `"collectTraces": false` in den Settings.

In der REPL: `/plan PLAN.md T04`. Aufgaben stehen als `# T04 – Titel` im Plan, mit `git add …` und `git commit -m "…"` am Ende.

1. **Umsetzer:** frischer Subagent, sieht nur die Regeln und seine Aufgabe im Wortlaut, hat keine Shell und darf nur die Dateien aus `git add` ändern.
2. **Prüfung durch das Programm:** Prüfbefehle des Plans, erwartete Testzahl, geforderter Code wörtlich vorhanden, keine fremden Dateien.
3. **Prüfer:** zweiter Subagent vergleicht Änderung und Aufgabe.
4. Erst dann ein lokaler Commit. Nach zwei erfolglosen Korrekturen hält der Lauf an.

Mit der Oberfläche (`--ui`) stehen die Pläne des Ordners im Bereich „Pläne“: Aufgaben, Stand und Prüfbefehle ansehen, dann starten. „Starten“ gibt den ganzen Lauf samt Prüfbefehlen frei.

Unterbrechen geht jederzeit mit `Strg+C`. Derselbe Befehl überspringt Fertiges und setzt eine angefangene Aufgabe fort.

## Webseiten, Apps, Canvas und Logos entwerfen

Im Bereich „Design“ beschreibst du in einem Satz, was du willst, oder legst es genauer fest. Dort entwirft das Modell eine Webseite, eine klickbare App-Oberfläche, eine Canvas (Plakat, Kachel, Folie in fester Größe) oder ein Logo, und du siehst sie daneben:

1. Art, Titel und Zweck angeben, auf Wunsch ein Bild als Vorlage. Der erste Entwurf dauert zwei bis vier Minuten.
   Fehlen Angaben wie Ort oder Termin, setzt das Modell Beispiele ein und nennt sie: vor dem Veröffentlichen ersetzen.
2. Unter „Bearbeiten“ ein Element anklicken und schreiben, was sich daran ändern soll. Der Rest bleibt, wie er ist.
   Mit den Pfeiltasten wechselst du das Element, `Esc` wählt das umgebende.
3. Unter „Ansehen“ reagieren Knöpfe und Navigation, dazu Handy, Tablet, Desktop oder eine eigene Breite.

Unter „Bearbeiten“ geht vieles auch ohne Modell, sofort und auch während der Agent an etwas anderem arbeitet:

- Doppelklick auf Text: direkt tippen. `Enter` übernimmt, `Esc` verwirft.
- Ziehen: Element zwischen seine Nachbarn schieben, auf einer Canvas frei legen (rastet an Kanten und Mitten ein, `Alt` schaltet das ab).
- Griffe am Rand: Breite ändern, bei Bildern und auf einer Canvas auch die Höhe.
- Rechts daneben: Text, Farben, Schrift, Abstände, Ecken. Bei Webseiten und Apps gelten sie für alle Breiten.
- `Strg+D` dupliziert, `Entf` löscht, `Alt+Pfeil` verschiebt, `Strg+Z` und `Strg+Y` nehmen zurück und wiederholen.

Eine Canvas lässt sich auch leer beginnen und mit Text, Rechteck und Kreis selbst füllen. Ihr PNG hat genau die gewählte Größe.

**Logos** entstehen in drei Richtungen nacheinander: Bildzeichen mit Namen, Wortmarke, Monogramm. Du nimmst eine, die anderen bleiben als Fassungen. Drei Varianten gehen auf Wunsch auch bei den anderen Arten.
Ein Klick wählt die ganze Gruppe, ein Doppelklick ein Teil daraus. Teile lassen sich ziehen, an der Ecke im Verhältnis vergrößern und umfärben; mit der Tastatur verschiebt `Alt+Pfeil`, `Alt++` und `Alt+-` ändern die Größe. Daneben siehst du das Logo in 32 Pixeln und auf dunklem Grund.

**Selbstprüfung:** Nach jedem Schreiben misst das Programm im Browser nach: überdeckte und abgeschnittene Texte, seitliches Rollen am Handy, zu wenig Kontrast, doppelte Kennungen, falsche Wochentage bei Terminen. Bei Logos dazu fehlende oder verdeckte Buchstaben, Größe und Sitz. Die Befunde gehen an das Modell zurück.
Den ersten ganzen Entwurf sieht es sich außerdem einmal selbst an und bessert nach. Das braucht ein Modell, das Bilder versteht, und lässt sich im Formular abschalten. Es findet grobe Fehler, keine schlechten Ideen.

**Eigene Bilder** kommen über den Knopf „Bild“, durch Ziehen auf die Vorschau oder mit `Strg+V` hinein: hinter das gewählte Element oder an die Stelle des gewählten Bildes. Sie liegen unter `design/<name>/bilder/`, zusammen höchstens 20 MB.

**Eigener Stil:** Unter „Stil dieses Ordners“ legst du Farben, Schriften, Ecken und Logo fest, die jeder neue Entwurf übernimmt. „Speichern“ → „Als Stil übernehmen“ liest sie aus einem fertigen Entwurf ab. Abgelegt in `design/stil.json`; bestehende Entwürfe ändern sich dadurch nicht.

Handänderungen werden zur Fassung, sobald das Modell den nächsten Auftrag bekommt oder du den Entwurf schließt. Zurücknehmen geht bis dahin; ältere Stände holst du über die Fassungen.

Jeder Auftrag ergibt eine Fassung. Eine alte zurückzuholen legt eine neue an und löscht nichts. Gespeichert wird als HTML, PNG in voller Höhe oder PDF,
ein Logo als SVG, als PNG mit durchsichtigem Grund (512 und 1024) und als ICO. Bis auf HTML braucht es dafür Chrome, Edge oder Chromium.
Schrift im Logo bleibt im SVG Schrift: Fehlt sie auf einem anderen Rechner, sieht es dort anders aus. PNG und ICO sind davon nicht betroffen.
„An Agent übergeben“ legt im Bereich „Agent“ einen fertigen Auftrag ins Eingabefeld, um den Entwurf ins Projekt einzubauen.

Entwürfe liegen als eine HTML-Datei im Projekt unter `design/<name>/entwurf.html` und lassen sich dort auch von Hand ändern.
Das Gespräch dazu steht in `.proletaria/design/`. Im Bereich „Design“ hat das Modell keine Shell und schreibt nur an diesem Entwurf.
Entwürfe laufen abgeschottet: kein Zugriff auf die Oberfläche und kein Netz. Eine kleine Lücke bleibt unter „Ansehen“: Ein eigens dafür
geschriebenes Skript könnte noch Verbindungen anstoßen und so Inhalte des Entwurfs verraten, sonst nichts. Unter „Bearbeiten“ und beim PNG geht das nicht.

## Analyse mit anti-ki

Ist anti-ki als MCP-Server eingetragen, prüft der Bereich „Analyse“ der Oberfläche Texte auf Narrative und zeigt Themen, Netzwerk, zeitnahe Cluster und Quellen des Archivs.

Eintrag in `~/.proletaria/settings.json`, der Name muss `anti-ki` lauten:

```json
{
  "mcpServers": {
    "anti-ki": {
      "type": "stdio",
      "command": "<anti-ki>/.venv/Scripts/python.exe",
      "args": ["-P", "-m", "mcp_server.server"],
      "env": { "PYTHONPATH": "<anti-ki>", "LLM_URL": "http://localhost:8090/v1", "LLM_MODEL": "qwen4", "EMBED_MODEL": "ollama:bge-m3" }
    }
  }
}
```

- `-P` (ab Python 3.11) gehört dazu: Sonst lädt Python Ordner wie `config` oder `agents` aus dem geöffneten Projekt statt aus anti-ki.
- „Text prüfen“ braucht den Modellserver, „Quellen“ Ollama für die Einbettungen. Themen, Netzwerk und Cluster liegen in Neo4j. Läuft es nicht, startet der Knopf „Datenbank starten“ Docker Desktop.
- Eine Prüfung dauert etwa eine halbe Minute, mit Gegennarrativen länger. So lange arbeitet der Agent nicht, beide teilen sich das Modell.
- Neue Artikel liest anti-ki im Terminal ein: `python cli/antiki.py ingest --rss --graph`.
- Das Ergebnis ist die Einschätzung eines Sprachmodells, kein Faktencheck. Cluster zeigen nur, dass Medien zeitnah über dasselbe Thema berichten.

## Word und PDF

Das Werkzeug `export_document` macht aus einer Markdown-Datei ein DOCX und ein PDF mit gleichem Inhalt (A4, einspaltig).
Für PDF wird ein vorhandener Chrome, Edge oder Chromium genutzt (`PROLETARIA_BROWSER` setzt den Pfad), LibreOffice ist nicht nötig.

## Mit lokalem Modell

`openai-compatible` spricht jede Schnittstelle im OpenAI-Format
(`/models`, `/chat/completions` mit Tool-Aufrufen).

| Backend | Base-URL | Modell | Wann |
|---|---|---|---|
| **llama-server** | `http://localhost:8090/v1` | Qwen4-35B-A3B, `UD-IQ4_XS` | Standard: zwei Agenten zugleich mit je 64k Kontext |
| **Ollama** | `http://localhost:11434/v1` | jedes Ollama-Modell | geht weiter, wird bei dieser Adresse automatisch gestartet |

```bash
bun run src/main.ts --provider openai-compatible --base-url http://localhost:8090/v1 \
  --model qwen4 --probe-provider
```

`--probe-provider` prüft nur die Verbindung (`/models`) und beendet sich.
Ohne die Option startet die REPL.

### Umgebungsvariablen

| Variable | Bedeutung | Standard |
|---|---|---|
| `PROLETARIA_PROVIDER` | `stub-local` oder `openai-compatible` | `stub-local` |
| `PROLETARIA_MODEL` | Modellname für den Provider | `proletaria-stub` |
| `PROLETARIA_BASE_URL` | Base-URL der OpenAI-kompatiblen API | `http://localhost:11434/v1` |
| `PROLETARIA_API_KEY_ENV` | Name der Variable, die den API-Key enthält | `PROLETARIA_API_KEY` |
| `PROLETARIA_API_KEY` | API-Key (lokal beliebig, z. B. `dummy`) | – |
| `PROLETARIA_CONTEXT_TOKENS` | Kontextfenster des Modells in Tokens, muss zum Server passen (siehe unten) | `8192` |
| `PROLETARIA_OUTPUT_RESERVE_TOKENS` | Platz für Denken und Antwort, zugleich Obergrenze je Durchlauf | ein Viertel des Fensters, bei 8k `1536` |
| `PROLETARIA_CONTEXT_CHARS` | hartes Zeichenbudget für den Verlauf, überschreibt die Rechnung | – |

```bash
# Linux/macOS
export PROLETARIA_PROVIDER=openai-compatible
export PROLETARIA_BASE_URL=http://localhost:8080/v1
export PROLETARIA_MODEL=qwen3.6-35b-a3b
export PROLETARIA_API_KEY=dummy
```

```bat
:: Windows (cmd)
set PROLETARIA_PROVIDER=openai-compatible
set PROLETARIA_BASE_URL=http://localhost:8080/v1
set PROLETARIA_MODEL=qwen3.6-35b-a3b
set PROLETARIA_API_KEY=dummy
```

> **Achtung:** Die Umgebungsvariablen wirken nur beim **ersten** Start in einem
> Arbeitsordner. Danach gilt die in `.proletaria/` gespeicherte Konfiguration.
> Zum Wechseln des Backends die CLI-Optionen nutzen oder `.proletaria/` löschen
> (dabei geht die gespeicherte Sitzung verloren).

## CLI

```
--prompt, -p <text>   Einmal-Prompt (auch: Text ohne Option)
--once                nach einer Antwort beenden
--ui                  Oberfläche im Browser statt im Terminal
--trust               diesem Ordner ohne Rückfrage vertrauen, für Skripte (wird gemerkt)
--new                 neue Sitzung statt die letzte dieses Ordners fortzusetzen
--provider <id>       stub-local | openai-compatible
--model <name>        Modellname
--base-url <url>      Base-URL der OpenAI-kompatiblen API
--api-key-env <var>   Variable mit dem API-Key
--probe-provider      nur Verbindung prüfen
--help, -h            Hilfe
```

REPL-Befehle: `/help`, `/status`, `/mode <modus>`, `/think on|off`, `/clear`, `/exit`.

## Prüfen

```bash
bun run check   # Typprüfung (tsc --noEmit)
bun test        # alle Tests, ohne Modell und ohne Grafikkarte
```

## Weitere Doku

- Entscheidungen (ADR): [`docs/assistant/adr/`](../docs/assistant/adr/)
- Entwürfe und Umsetzungspläne: [`docs/superpowers/`](../docs/superpowers/)
- Frühe Planung: `../PROLETARIALLM_*.md`

## Kontextfenster

Ollama und llama.cpp schneiden einen Prompt, der größer als ihr Kontextfenster ist, **ohne Fehlermeldung** ab. Der Agent rechnet sein Verlaufsbudget deshalb aus dem Fenster:

```
Verlauf (Zeichen) = (Fenster − System-Prompt und Tool-Schemas − Antwortreserve) × 3
```

System-Prompt und die eingebauten Tool-Schemas belegen allein schon gut 10.000 Zeichen (etwa 3.500 Tokens).

Das Fenster muss an **zwei** Stellen gleich eingestellt sein:

1. **Beim Server.** llama-server: `-c`, geteilt durch die Zahl der Plätze `-np`. Ollama: `PARAMETER num_ctx` in der Modelfile oder `OLLAMA_CONTEXT_LENGTH`.
2. **Beim Agenten.** `contextTokens` in den Settings oder `PROLETARIA_CONTEXT_TOKENS`. Ohne Angabe gelten vorsichtige 8192.

### Qwen4 einrichten

Gemessen für eine RX 9070 XT (16 GB) mit 32 GB Arbeitsspeicher. Werte und Vergleich stehen unter [`benchmarks/2027-01-qwen4`](../benchmarks/2027-01-qwen4/README.md).

1. Von [`unsloth/Qwen4-35B-A3B-GGUF`](https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF) beide Dateien aus `UD-IQ4_XS` und `mmproj-BF16.gguf` laden.
2. In `~/.proletaria/settings.json` eintragen, mit den eigenen Pfaden:

```json
{
  "provider": "openai-compatible",
  "baseUrl": "http://localhost:8090/v1",
  "model": "qwen4",
  "contextTokens": 65536,
  "reasoning": "off",
  "modelServer": {
    "command": "C:\\Users\\<name>\\AppData\\Local\\Programs\\Ollama\\lib\\ollama\\llama-server.exe",
    "args": [
      "--model", "<ordner>\\UD-IQ4_XS\\Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf",
      "--mmproj", "<ordner>\\mmproj-BF16.gguf",
      "--alias", "qwen4", "--host", "127.0.0.1", "--port", "8090", "--no-webui", "--offline", "--jinja",
      "-c", "131072", "-np", "2", "-b", "2048", "-ub", "2048",
      "-ngl", "99", "--n-cpu-moe", "20", "-ot", "per_layer_token_embd=CPU", "--load-mode", "dio", "--lazy-mode", "on",
      "-fa", "on", "-ctk", "q8_0", "-ctv", "q8_0", "--cache-ram", "2048",
      "--spec-type", "draft-mtp", "--spec-draft-n-max", "3",
      "--temp", "0.7", "--top-p", "0.8", "--top-k", "20", "--min-p", "0",
      "--sleep-idle-seconds", "300"
    ],
    "env": { "GGML_BACKEND_PATH": "C:\\Users\\<name>\\AppData\\Local\\Programs\\Ollama\\lib\\ollama\\vulkan\\ggml-vulkan.dll" }
  }
}
```

`-c 131072` mit `-np 2` gibt jedem der zwei Plätze 64k, passend zu `contextTokens`.

| Schalter | Warum |
|---|---|
| `--n-cpu-moe 20` | legt einen Teil der Experten in den Arbeitsspeicher. Mit 18 läuft der Grafikspeicher bei 128k über |
| `--load-mode dio` | lässt rund 9 GB Arbeitsspeicher frei, mit `mmap` bleibt weniger als 1 GB |
| `--spec-type draft-mtp` | schlägt bis zu drei Tokens im Voraus vor. Der größte Gewinn beim Tempo |
| `--mmproj` | das Bildmodul, damit das Modell Bilder lesen kann |
| `--sleep-idle-seconds 300` | gibt die Karte nach fünf Minuten ohne Anfrage frei. Das Aufwachen dauert rund 10 Sekunden |

**Kein `--reasoning off` am Server.** Das Programm schaltet das Denken je Anfrage: Der Umsetzer arbeitet ohne, der Prüfer mit. Am Server abgeschaltet, denkt auch der Prüfer nicht und lehnt richtigen Code ab.

`modelServer` gilt nur aus `~/.proletaria/settings.json`. In einem Projekt wird der Eintrag ignoriert, sonst könnte ein fremder Ordner Programme starten. Startet der Server nicht, steht der Grund in `~/.proletaria/modellserver.log`.

Wird eine Antwort trotzdem am Token-Limit abgeschnitten, arbeitet der Agent ohne Denken in kleineren Schritten weiter.
Nach vier Abbrüchen in Folge hört er mit einer sichtbaren Meldung auf.
