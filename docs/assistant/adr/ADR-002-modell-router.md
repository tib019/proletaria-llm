# ADR-002: Zwei Modelle per Router
**Status:** abgelöst durch [ADR-009](ADR-009-ein-modell-27b.md) · 2026-12-27 (zuvor akzeptiert · 2026-12-13)

## Kontext
`proletaria-llm-ft` (QLoRA auf Qwen3-8B) wurde mit `enable_thinking=False`, 2048 Tokens Kontext
und ohne Tool-Call-Beispiele trainiert. Das Framing sitzt, Tool-Calling und Reasoning sind damit
nicht abgesichert. `proletaria-llm` (Qwen3.8-27B + System-Prompt) ist unverändert und kann beides.

## Entscheidung
Der Agent bekommt einen Router: Turns ohne Tool-Bedarf (Gespräch, Theorie) gehen an das
ft-Modell; sobald Tools gebraucht werden, übernimmt das unveränderte Modell mit demselben
System-Prompt. Die Entscheidung trifft eine Regel (Tool-Bedarf im Prompt / Skill / Subagent),
später optional ein kleines Klassifikationsmodell.

## Alternativen
- **Nur ft-Modell.** Erst sinnvoll, wenn es das Eval-Gate aus ADR-003 besteht.
- **Nur unverändertes Modell mit System-Prompt.** Verliert das trainierte Framing.

## Konsequenzen
- Zwei Modelle im VRAM ist auf 16 GB nicht drin → Ollama lädt um (Latenz beim Wechsel), siehe ADR-007.
- Fällt weg, sobald ein ft-Modell das Gate besteht.
