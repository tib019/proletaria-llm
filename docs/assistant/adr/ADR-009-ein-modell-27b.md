# ADR-009: Ein Modell, Qwen 3.8-27B; Fine-Tuning nur auf dem 27B, gemietet
**Status:** abgelöst durch [ADR-013](ADR-013-qwen4-ueber-llama-server.md) · 2027-01-02 (zuvor akzeptiert · 2026-12-27) · löst [ADR-002](ADR-002-modell-router.md) und [ADR-003](ADR-003-training-tool-thinking.md) ab

## Kontext
- `proletaria-llm-ft` (QLoRA auf Qwen3-8B) ist dem unveränderten Qwen 3.8-27B klar unterlegen.
  Für Agentenbetrieb, Pläne und Design ist das 27B das leistungsstärkere Modell.
- Der Router aus ADR-002 gab dem schwächeren Modell das Gespräch und kostete bei jedem Wechsel
  ein Umladen (ADR-007). Das Eval-Gate aus ADR-003 sollte ein 8B-Modell absichern, das nicht mehr eingesetzt wird.
- QLoRA auf 27B braucht laut Unsloth mindestens 22 GB Grafikspeicher, in der Praxis werden 24 GB als Untergrenze genannt.
  Die RX 9070 XT hat 16 GB. Inferenz in Q3 mit 64k Kontext läuft darauf (siehe `proletariallm/README.md`).

## Entscheidung
1. **Ein Modell:** `proletaria-llm` ist Qwen 3.8-27B. Kein Router, kein `proletaria-llm-ft` auf 8B.
2. **Fine-Tuning, wenn überhaupt, nur auf dem 27B** und auf einer gemieteten GPU:
   - RunPod RTX A6000 (48 GB), etwa 0,50–0,70 $/h. 24 GB (RTX 4090) geht, wird bei langen Verläufen aber knapp.
   - Zuerst ein Rauchtest mit `--max-steps 30`, danach der volle Lauf. Den Pod sofort nach dem Herunterladen beenden.
   - Volume mit gut 60 GB für das gemergte 16-Bit-Modell vor dem GGUF-Export.
3. **Export in Q3,** nicht im Standard `q4_k_m`: Q4 belegt bei 27B allein schon fast die ganze Karte.
   ```bash
   python training/finetune_qlora.py --base-model <Qwen3.8-27B von Unsloth, Name auf Hugging Face prüfen> \
     --max-seq-len 8192 --gguf-quant q3_k_m
   ```
4. **Tool-Verläufe in die Trainingsdaten,** damit das Modell das Tool-Call-Format nicht verlernt.
5. **Laden unter demselben Namen,** damit die Agent-Settings unverändert bleiben:
   - Die vom Skript geschriebene Modelfile **nicht** verwenden: Ihr fehlt `num_ctx`, Ollama würde mit dem kleinen
     Standardfenster still abschneiden. Stattdessen die bestehende `Modelfile` nehmen und nur die erste `FROM`-Zeile
     auf die neue GGUF setzen; `SYSTEM` und `PARAMETER num_ctx 65536` bleiben.
   - Bildvariante (`proletaria-llm-bild`): die zweite `FROM`-Zeile mit dem Bildmodul aus der alten Modelfile übernehmen.
     Die LoRA ändert nur die Sprachschichten; mit einem Screenshot prüfen, ob das Modul noch passt.
   ```bash
   ollama cp proletaria-llm proletaria-llm-alt      # Rückfallebene
   ollama create proletaria-llm -f Modelfile
   ```
6. **Abnahme:** eine typische Plan-Aufgabe (`proletaria --plan`) mit dem neuen Modell. Erst wenn sie durchläuft,
   `proletaria-llm-alt` löschen.

## Alternativen
- **Router mit 8B-ft (ADR-002).** Schwächeres Modell im Gespräch, Umladen bei jedem Wechsel. Verworfen.
- **27B lokal trainieren.** Passt nicht in 16 GB; unter Windows mit AMD ist bitsandbytes zudem unzuverlässig. Verworfen.
- **Kein Fine-Tuning.** Bleibt möglich: Dann kommt die Rolle allein aus dem System-Prompt.

## Konsequenzen
- ADR-002 und ADR-003 sind abgelöst. Phase 2 entfällt bis auf das Streaming (ADR-008, erledigt).
- `training/` bleibt, das Standard-Basismodell im Skript (Qwen3-8B) gilt nur noch für Testläufe.
- Ohne Fine-Tuning trägt nur der System-Prompt die Rolle. Der Agent schickt über die OpenAI-Schnittstelle einen eigenen
  System-Prompt, der bei Ollama den `SYSTEM`-Text der Modelfile ersetzt. Soll die Ausrichtung der Modelfile auch im Agenten
  gelten, gehört sie in `identity` bzw. `appendSystemPrompt`.
