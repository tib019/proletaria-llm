# Projektscope: ProletariaLLM

## Problem
Leistungsfähige Coding-Agenten laufen meist über fremde Server: laufende Kosten, Bindung an einen Anbieter, und der eigene Code verlässt den Rechner.

## Lösung
ProletariaLLM ist ein Agent, der mit einem lokalen Modell auf normaler Hardware arbeitet. Er ändert Dateien, führt Befehle aus, arbeitet Pläne ab und verwaltet in der „Firma“ dauerhafte Agenten für mehrere Projekte.

## Im Umfang
- Agent mit Werkzeugen, Rechten und fortsetzbaren Sitzungen
- Oberfläche als Windows-Programm, im Browser und im Terminal
- Pläne: umsetzen, prüfen, begutachten, lokal committen
- Firma: Räume, Agenten, Aufträge und Pläne mit eigenem Workspace und Abnahme
- Design: Webseiten, App-Oberflächen, Canvas und Logos
- Skills, Plugins, Hooks und MCP im Format von Claude Code
- Skripte für Korpus, Fine-Tuning und Suche in eigenen Texten

## Nicht im Umfang
- Betrieb als öffentlicher Dienst, mehrere Nutzer
- Cloud als Voraussetzung
- Eigenes Grundmodell

## Technik
| Komponente | Technologie |
|---|---|
| Programm und Agent | TypeScript, Bun |
| Oberfläche | React |
| Modell | Qwen4-35B-A3B über llama-server (OpenAI-kompatible Schnittstelle), Ollama bleibt möglich |
| Training | Python, PyTorch, Unsloth |
| Suche in eigenen Texten | ChromaDB |
