# CONTEXT.md — ProletariaLLM Home-Assistant

> **Stand 2027-01-01:** Phase 1 (Werkzeuge) ist umgesetzt, aus Phase 2 das Streaming; Router und 8B-Modell entfallen (ADR-009). Sprache und OS-Integration (Phasen 3 bis 5) sind noch nicht begonnen. Dazugekommen sind Oberfläche, Design und Firma, beschrieben in [`proletariallm/README.md`](../../proletariallm/README.md).

## 1 · Auftrag

Aus ProletariaLLM wird ein lokaler Home-Assistant, der:

- Sprachbefehle aufnimmt (Weckwort → Spracherkennung) und als Prompt an den Agenten gibt
- auf OS-Ebene läuft (Dienst, startet mit der Sitzung, Zugriff auf Dateisystem, Desktop und CLI)
- komplett lokal antwortet (eigenes Modell, eigener System-Prompt)
- volles Tooling hat, wie es aktuelle Coding-Agenten bieten (Referenz: Claude Code)
- agentisches Coding sicher betreibt, ohne den Zugriff künstlich einzuschränken
- über Plugins, Hooks und Skills erweiterbar ist
- gut reasoned

**Erfolg misst sich an:** Ein Sprachbefehl wie „leg im Projekt X einen Branch an, fix den
fehlschlagenden Test und sag mir, was es war“ läuft ohne Tastatur bis zum Ergebnis durch, und
ein falsch erkanntes Weckwort oder eine manipulierte Datei kann dabei nichts Unumkehrbares auslösen.

## 2 · Scope — was ausdrücklich NICHT gebaut wird

- **Kein eigener Kernel-Agent.** Der Assistent läuft im Userspace als systemd-User-Dienst.
  Root-Aktionen gehen über gezielte sudo/polkit-Regeln, nicht über einen Root-Prozess.
  (Das KI-OS ist ein eigenes Vorhaben und baut später auf diesem Dienst auf.)
- **Kein eigenes Speech-Modell.** whisper.cpp, Piper, openWakeWord werden genutzt, nicht trainiert.
- **Keine Cloud-Pflicht.** Remote-Provider bleiben möglich, aber nichts setzt sie voraus.
- **Kein eigenes Tool-, Hook- oder Skill-Format.** Formate von Claude Code werden übernommen
  (ADR-001), damit vorhandene Skills, Hooks und MCP-Server ohne Umbau laufen.
- **Oberfläche nur lokal.** Terminal plus lokale Web-Oberfläche, siehe `docs/superpowers/specs/2026-12-26-oberflaeche-design.md`. Ein Tray/Overlay kommt frühestens Phase 5.
- **Kein Multi-User.** Ein Rechner, ein Nutzer.

## 3 · Architektur & Stack

```mermaid
graph LR
  Mic[Mikrofon] --> WW[openWakeWord]
  WW --> VAD[Silero VAD]
  VAD --> STT[whisper.cpp<br/>large-v3-turbo]
  STT -->|Prompt| D[proletariallm-daemon]
  D --> Agent[Agent-Loop<br/>Hooks · Rechte · Skills]
  Agent --> M[Qwen4-35B-A3B<br/>llama-server]
  Agent --> T[Built-in Tools]
  Agent --> MCP[MCP-Server<br/>Desktop · Browser · …]
  Agent -->|Text-Stream| TTS[Piper TTS]
  TTS --> Spk[Lautsprecher]
```

| Schicht | Stack |
|---|---|
| Agent-Runtime | TypeScript, Bun/Node, `proletariallm/` |
| LLM-Backend | llama-server mit Qwen4 (OpenAI-kompatibel, SSE), Ollama bleibt möglich |
| Voice | Python-Daemon: openWakeWord, Silero VAD, whisper.cpp (Vulkan/CPU), Piper |
| OS | systemd `--user`, Unix-Socket zwischen Voice-Daemon und Agent |
| Desktop | MCP-Server: ydotool, grim/spectacle, wl-clipboard, AT-SPI, notify-send |
| Sicherheit | Argumentbasierte Rechte, PreToolUse-Guard, btrfs/snapper, Git-Checkpoints |

## 4 · Teststrategie

- **Unit:** jedes Tool einzeln (Lesen, Schreiben, Edit-Eindeutigkeit, Grep, Glob, Bash-Timeout)
- **Regeln:** Rechte- und Hook-Matching. **Negativtest Pflicht:** zu jeder Blockregel ein Test,
  der belegt, dass harmlose Befehle (`ls`, `rm` im Projekt) *nicht* blockiert werden
- **Konsistenz:** Tool-Call-Verlauf, der an den Provider geht, entspricht dem Sessionspeicher
- **Modell-Eval (Gate vor jedem neuen ft-Modell):** fester Satz Tool-Call-Aufgaben;
  Format-Trefferquote und Aufgabenerfolg gegen das unveränderte Basismodell
- **E2E:** Sprachdatei rein → erwartete Tool-Aufrufe → gesprochene Antwort raus

## 5 · ADRs

| Nr | Entscheidung |
|---|---|
| [001](adr/ADR-001-claude-code-formate.md) | Eigene Runtime, aber Tool-, Hook-, Skill-, Plugin- und MCP-Formate von Claude Code |
| [002](adr/ADR-002-modell-router.md) | ~~Zwei Modelle per Router~~ abgelöst durch 009 |
| [003](adr/ADR-003-training-tool-thinking.md) | ~~SFT mit Tool-Call- und Thinking-Beispielen, Eval-Gate~~ abgelöst durch 009 |
| [004](adr/ADR-004-voice-pipeline.md) | Voice: openWakeWord → VAD → whisper.cpp → Agent-Stream → Piper |
| [005](adr/ADR-005-os-integration.md) | systemd-User-Dienst, Desktop über MCP, Root nur über gezielte Regeln |
| [006](adr/ADR-006-sicherheit-mechanik.md) | Voller Zugriff, abgesichert durch Mechanik statt Verbote |
| [007](adr/ADR-007-vram-budget.md) | GPU fürs LLM, Speech auf CPU |
| [008](adr/ADR-008-streaming.md) | SSE-Streaming im Provider, TTS satzweise |
| [009](adr/ADR-009-ein-modell-27b.md) | ~~Ein Modell (Qwen 3.8-27B), Fine-Tuning nur auf gemieteter GPU~~ abgelöst durch 013 |
| [010](adr/ADR-010-firma-ueber-den-projekten.md) | Die Firma ist eine Ebene über den Projekten |
| [011](adr/ADR-011-auftrag-im-eigenen-prozess.md) | Ein Prozess je Auftrag, gewechselt wird zwischen Aufträgen |
| [012](adr/ADR-012-plan-als-ein-auftrag.md) | Ein Plan ist ein Auftrag |
| [013](adr/ADR-013-qwen4-ueber-llama-server.md) | Ein Modell (Qwen4-35B-A3B) über llama-server, nach eigener Messung |
| [014](adr/ADR-014-plan-geteilt-im-raum.md) | Ein Raum teilt sich einen Plan, mit Abhängigkeiten und einem Sammelzweig |

## 6 · Repo-Struktur & Doku

```
proletariallm/src/
  runtime/tools/core/     Built-in Tools (ADR-001)
  runtime/hooks/          Hook-Engine
  runtime/skills/         SKILL.md-Loader
  runtime/plugins/        plugin.json-Loader
  runtime/mcp/            MCP-Client (stdio)
  policy/permissions/     Rechte inkl. Argument-Regeln
voice/                    (Phase 3) Python-Voice-Daemon
deploy/systemd/           (Phase 4) Unit-Dateien
docs/assistant/           dieser Plan, ADRs, Tool-Referenz
```

## 7 · Arbeitsweise

- Branch je Phase, PR gegen `main`
- Jede Entscheidung, die später jemand begründen muss, bekommt einen ADR — vor dem Code
- Guardrails, die zählen, werden durch Hook oder Test erzwungen, nicht nur aufgeschrieben

## 8 · Definition of Done

| | |
|---|---|
| **Technisch fertig** | `tsc` sauber, alle Tests grün inkl. Negativtests, Modell-Eval-Gate bestanden |
| **Fachlich abgenommen** | Tobi hat den Ablauf auf seinem Rechner per Sprache durchlaufen und bestätigt |

## Phasen

| Phase | Inhalt | Abnahme |
|---|---|---|
| **1 · Tooling** | Komplettes Tool-Set, Hooks, Skills, Plugins, MCP, Argument-Rechte, Agent-Loop ohne 3-Schritt-Limit | Coding-Aufgabe über CLI mit unverändertem Qwen läuft durch |
| **2 · Modell** | SSE-Streaming, Router, SFT-Datensatz mit Tool/Thinking, Eval-Gate | ft-Modell besteht Gate oder Router übernimmt |
| **3 · Voice** | Python-Voice-Daemon, Socket zum Agenten, Sprachbestätigung | Sprachbefehl → Antwort gesprochen |
| **4 · OS** | systemd-Units, Desktop-MCP-Server, sudo/polkit-Regeln, snapper-Hook | läuft nach Login ohne Terminal |
| **5 · Komfort** | Barge-in, Tray, Notifications, eigenes Wake-Word trainieren | Alltagsbetrieb eine Woche |
