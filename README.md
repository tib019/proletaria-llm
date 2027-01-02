# ProletariaLLM

Ein Coding-Agent, der vollständig auf dem eigenen Rechner läuft: Er liest und ändert Dateien, führt Befehle aus, arbeitet Pläne ab, entwirft Oberflächen und prüft seine Arbeit. Kein Abo und keine Cloud; das Sprachmodell (Qwen4-35B-A3B) läuft auf der eigenen Grafikkarte.

Entwickelt von Tobias Buß. Das Projekt ist in Arbeit, Schnittstellen und Dateiformate können sich noch ändern.

## Was es kann

| Bereich | Kurz gesagt |
|---|---|
| **Agent** | Chat mit Werkzeugen für Dateien, Shell, Suche, Web und GitHub (nur lesend), Rechte je Befehl, Sitzungen zum Fortsetzen |
| **Pläne** | Arbeitet einen Markdown-Plan Aufgabe für Aufgabe ab: umsetzen, prüfen, begutachten, lokal committen |
| **Firma** | Räume mit dauerhaften Agenten für mehrere Projekte. Jeder Auftrag läuft in einem eigenen Git-Worktree und kommt erst nach deiner Abnahme ins Projekt |
| **Design** | Entwirft Webseiten, App-Oberflächen, Canvas und Logos, direkt in der Vorschau bearbeitbar |
| **Analyse** | Wertet Texte und Quellen aus, wenn anti-ki eingerichtet ist |
| **Erweiterungen** | Skills, Plugins, Hooks und MCP-Server im Format von Claude Code |

Bedienen lässt es sich als Windows-Programm, im Browser oder im Terminal. Die Firma gibt es nur im Windows-Programm.

## Schnellstart (Windows)

Voraussetzungen: [Git](https://git-scm.com), [Bun](https://bun.sh), [Ollama](https://ollama.com) (bringt den Modellserver `llama-server` mit), eine Grafikkarte mit 16 GB und 32 GB Arbeitsspeicher.

```powershell
git clone https://github.com/tib019/proletaria-llm.git
cd proletaria-llm
bun install --cwd proletariallm
bun run --cwd proletariallm build:exe
```

Dann das Modell laden (33 GB) und den Modellserver eintragen, beides steht unter [Qwen4 einrichten](proletariallm/README.md#qwen4-einrichten). Danach `proletariallm\dist\ProletariaLLM.exe` starten und einen Projektordner wählen. Den Modellserver startet das Programm selbst.

Alles Weitere zu Bedienung, Einstellungen und Terminal steht in der [Anleitung](proletariallm/README.md).

## Gemessen statt geraten

Welches Modell läuft, entscheidet eine eigene Messung auf der eigenen Karte: Tempo, Speicher, Programmieraufgaben mit verdeckten Tests und ganze Aufträge. Methode, Rohdaten, Skripte und Grenzen stehen unter [`benchmarks/2027-01-qwen4`](benchmarks/2027-01-qwen4/README.md), die Entscheidung in [ADR-013](docs/assistant/adr/ADR-013-qwen4-ueber-llama-server.md).

## So arbeitet es

```mermaid
graph LR
    Nutzer --> UI[Programm, Browser oder Terminal]
    UI --> Agent[Agent]
    UI --> Firma[Firma: Räume und Aufträge]
    Firma -->|ein Prozess je Auftrag| Plan[Plan-Ablauf]
    Agent --> Plan
    Agent --> Tools[Werkzeuge mit Rechteprüfung]
    Plan --> Tools
    Agent --> Modell[Qwen4 über llama-server]
    Plan --> Modell
```

Zur Sicherheit: Das Programm lauscht nur auf `127.0.0.1`. Ordner mit eigenen Hooks, MCP-Servern oder Rechten werden erst nach deiner Zustimmung geöffnet. Prüfbefehle laufen mit deinen Rechten; ein Worktree trennt Arbeitsstände, er ist keine Sandbox.

## Aufbau des Repos

| Ordner | Inhalt |
|---|---|
| [`proletariallm/`](proletariallm/README.md) | Das Programm: Agent, Oberfläche, Firma, Design (TypeScript, Bun, React) |
| `docs/assistant/` | [Werkzeuge](docs/assistant/TOOLS.md), [Vorhaben](docs/assistant/CONTEXT.md) und Entscheidungen (ADR) |
| `docs/superpowers/` | Entwürfe und Umsetzungspläne der einzelnen Ausbaustufen |
| `docs/project/` | [Umfang des Projekts](docs/project/SCOPE.md) |
| `training/`, `rag/`, `inference/` | Python-Skripte: Korpus, Fine-Tuning, Suchindex und einfacher Chat |
| `benchmarks/` | Messungen zur Modellwahl mit Skripten und Rohdaten |
| `PROLETARIA*.md` | Frühe Planungsdokumente, nicht mehr in jedem Punkt aktuell |

## Training und Suche in eigenen Texten (optional)

Für den Agenten wird nichts davon gebraucht.

```bash
pip install -r requirements_train.txt
python training/prepare_corpus.py   # ergibt data/pretrain.jsonl und data/sft.jsonl
python training/finetune_qlora.py   # QLoRA mit Unsloth, Export als GGUF

pip install -r requirements_inference.txt
python rag/build_index.py           # Suchindex aus data/pretrain.jsonl
python inference/chat.py --rag      # einfacher Chat mit Fundstellen
```

| Ort | Inhalt |
|---|---|
| `data/sources.json` | eigene Online-Quellen, Aufbau wie in `training/sources.json` |
| `data/corpus/own/` | eigene Texte (`.txt`, `.md`) |
| `data/books/<kategorie>/` | Bücher (`.txt`, `.md`, `.pdf`, `.epub`) |
| `data/qa/*.jsonl` | Frage-Antwort-Paare `{"question": …, "answer": …}` |

`data/` bleibt lokal und wird nicht versioniert. Urheberrechtlich geschützte Texte nur für das eigene Training nutzen; weder den Korpus noch damit trainierte Modelle veröffentlichen.

Das Fine-Tuning braucht Linux mit CUDA oder ROCm. Das Standardmodell passt zum Training nicht auf eine 16-GB-Karte, siehe [ADR-013](docs/assistant/adr/ADR-013-qwen4-ueber-llama-server.md).

## Entwickeln

```bash
bun run --cwd proletariallm check   # Typprüfung
bun --cwd=proletariallm test        # Tests, ohne Modell und ohne Grafikkarte
```

## Lizenz

[MIT](LICENSE)
