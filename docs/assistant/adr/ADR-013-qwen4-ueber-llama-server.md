# ADR-013: Ein Modell, Qwen4-35B-A3B über llama-server
**Status:** akzeptiert · 2027-01-02 · löst [ADR-009](ADR-009-ein-modell-27b.md) ab

## Kontext
- In der Firma sollen zwei Agenten zugleich arbeiten, auf einer Karte mit 16 GB. Das 27B lief über Ollama mit 36 bis 39 Token/s und nur einer Anfrage zur Zeit.
- Qwen4-35B-A3B ist ein MoE-Modell: Je Token rechnen nur wenige Experten, ein Teil darf darum im Arbeitsspeicher liegen.
- Ollama bietet die dafür nötigen Schalter nicht an, bringt `llama-server` aber mit.

Gemessen in [`benchmarks/2027-01-qwen4`](../../../benchmarks/2027-01-qwen4/README.md), jeweils 27B (mit MTP beschleunigt) gegen Qwen4:

| | 27B | Qwen4 |
|---|---|---|
| zwei Agenten zusammen | rund 76 Token/s | rund 98 Token/s |
| Kontext je Agent bei zweien | 32k | 64k |
| Programmieraufgaben | 22 von 40 | 27 von 40, kein gesicherter Unterschied |
| zwei offene Aufträge, Prüfer denkt | 0 von 2 in 20 Minuten | 1 von 2 |
| dazu: Umsetzer denkt bei Korrekturen | nicht gemessen | 2 von 2 |

## Entscheidung
1. **Ein Modell auf allen Ebenen:** Qwen4-35B-A3B in `UD-IQ4_XS`, auch für Bilder. Kein eigenes Bildmodell mehr.
2. **`llama-server` statt Ollama,** zwei Plätze mit je 64k. Ollama bleibt als Anbieter möglich.
3. **Das Programm startet den Server.** Der Befehl steht als `modelServer` in `~/.proletaria/settings.json`. In Projekten wird er ignoriert, sonst könnte ein fremder Ordner Programme starten.
4. **Nach fünf Minuten Leerlauf** gibt der Server die Karte frei (gemessen: 14,5 auf 1,3 GB). Das Aufwachen dauert rund zehn Sekunden.
5. **Gedacht wird je Anfrage:** der Prüfer immer, der Umsetzer erst ab der ersten Korrektur.
6. **Fine-Tuning** ist für dieses Modell nicht geplant. Die Skripte in `training/` bleiben für Versuche.

## Alternativen
- **27B mit MTP behalten.** Auch damit langsamer und nur 32k je Agent. Verworfen.
- **Denken am Server abschalten.** Nahm auch dem Prüfer das Denken; er lehnte richtigen Code ab. Verworfen.

## Folgen
- Rund 11 GB Arbeitsspeicher sind belegt, solange das Modell geladen ist. Bei 32 GB wird es neben großen Programmen eng.
- Ein Update von Ollama kann `llama-server` verschieben oder ändern. Startet er nicht, steht der Grund in `~/.proletaria/modellserver.log`.
- Die Stichproben sind klein. Brechen Aufträge im Alltag oft ab, wird neu gemessen.
