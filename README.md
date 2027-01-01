# ProletariaLLM

Ein Coding-Agent, der vollständig auf dem eigenen Rechner läuft: Er liest und ändert Dateien, führt Befehle aus, arbeitet Pläne ab, entwirft Oberflächen und prüft seine Arbeit. Kein Abo und keine Cloud; das Sprachmodell läuft über [Ollama](https://ollama.com) auf der eigenen Grafikkarte.

Entwickelt von Tobias Buß. Das Projekt ist in Arbeit, Schnittstellen und Dateiformate können sich noch ändern.

## Was es kann

| Bereich | Kurz gesagt |
|---|---|
| **Agent** | Chat mit Werkzeugen für Dateien, Shell, Suche, Web und GitHub (nur lesend), Rechte je Befehl, Sitzungen zum Fortsetzen |
| **Pläne** | Arbeitet einen Markdown-Plan Aufgabe für Aufgabe ab: umsetzen, prüfen, begutachten, lokal committen |
| **Firma** | Räume mit dauerhaften Agenten für mehrere Projekte. Jeder Auftrag läuft in einem eigenen Git-Worktree und kommt erst nach deiner Abnahme ins Projekt |
| **Design** | Entwirft Webseiten, App-Oberflächen, Canvas und Logos, direkt in der Vorschau bearbeitbar |
| **Analyse** | Wertet Texte und Quellen aus, wenn [anti-ki](https://github.com/tib019/anti-ki) eingerichtet ist |
| **Erweiterungen** | Skills, Plugins, Hooks und MCP-Server im Format von Claude Code |

Bedienen lässt es sich als Windows-Programm, im Browser oder im Terminal. Die Firma gibt es nur im Windows-Programm.

## Schnellstart (Windows)

Voraussetzungen: [Git](https://git-scm.com), [Bun](https://bun.sh), [Ollama](https://ollama.com) und für das Standardmodell eine Grafikkarte mit 16 GB Speicher.

```powershell
git clone https://github.com/tib019/proletaria-llm.git
cd proletaria-llm
ollama create proletaria-llm -f Modelfile
bun install --cwd proletariallm
bun run --cwd proletariallm build:exe
```

Der zweite Schritt lädt das Modell (gut 12 GB). Danach `proletariallm\dist\ProletariaLLM.exe` starten und einen Projektordner wählen.

Damit das Programm das lokale Modell nutzt, gehört das hier in `~/.proletaria/settings.json`:

```json
{
  "provider": "openai-compatible",
  "baseUrl": "http://localhost:11434/v1",
  "model": "proletaria-llm",
  "contextTokens": 65536,
  "reasoning": "off"
}
```

Für das Kontextfenster von 64k auf 16 GB sind drei Umgebungsvariablen für Ollama nötig, siehe [64k auf der RX 9070 XT](proletariallm/README.md#64k-auf-der-rx-9070-xt). Alles Weitere zu Bedienung, Einstellungen und Terminal steht in der [Anleitung](proletariallm/README.md).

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
    Agent --> Modell[Lokales Modell über Ollama]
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
| `Modelfile` | Definition des Modells für Ollama |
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

Das Fine-Tuning braucht Linux mit CUDA oder ROCm. Das Standardmodell mit 27B passt zum Training nicht auf eine 16-GB-Karte, siehe [ADR-009](docs/assistant/adr/ADR-009-ein-modell-27b.md).

## Entwickeln

```bash
bun run --cwd proletariallm check   # Typprüfung
bun --cwd=proletariallm test        # Tests, ohne Modell und ohne Grafikkarte
```

## Lizenz

[MIT](LICENSE)
