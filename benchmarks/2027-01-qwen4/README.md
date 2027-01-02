# Qwen4-35B-A3B gegen Qwen 3.8-27B auf einer 16-GB-Karte

Januar 2027. Frage: Welches Modell soll den Coding-Agenten antreiben, wenn **zwei Agenten zugleich** auf einer einzigen RX 9070 XT arbeiten?

**Ergebnis:** Qwen4. Es ist schneller, gibt jedem Agenten doppelt so viel Kontext und hat in der endgültigen Einstellung beide offenen Aufträge fertig bekommen. Dass es *besseren Code* schreibt, ist mit diesen Zahlen nicht belegt. Die Entscheidung steht in [ADR-013](../../docs/assistant/adr/ADR-013-qwen4-ueber-llama-server.md).

## Auf einen Blick

| | Qwen 3.8-27B, vorher | 27B, beschleunigt | Qwen4-35B-A3B |
|---|---|---|---|
| Quantisierung | UD-Q3_K_XL | UD-Q3_K_XL | UD-IQ4_XS |
| Ein Agent, 8k Verlauf | 39 Token/s | 67 | **74** |
| Ein Agent, 35k Verlauf | 37 Token/s | 48 | **71** |
| Zwei Agenten zusammen, 8k | rund 64 Token/s | rund 76 | **rund 98** |
| Einlesen | rund 1.000 Token/s | rund 950 | **rund 1.900** |
| Kontext je Agent bei zweien | 32k | 32k | **64k** |

Median aus drei Läufen, bei zwei Agenten nach dem ersten Lauf zum Aufwärmen. Alle Werte stehen in [`rohdaten/tempo.jsonl`](rohdaten/tempo.jsonl). Mit Bildmodul ist Qwen4 etwa ein Zehntel langsamer.

## Was das Tempo gebracht hat

- **Vorhersage mehrerer Tokens (MTP):** beim 27B von 39 auf 67 Token/s. Drei Tokens im Voraus waren am besten, mit vier wurde es wieder langsamer.
- **Experten im Arbeitsspeicher:** Qwen4 ist größer als der Grafikspeicher. Weil je Token nur wenige Experten rechnen, darf ein Teil der Schichten im Arbeitsspeicher liegen (`--n-cpu-moe 20`).
- **Laden ohne `mmap`:** Mit `mmap` blieb weniger als 1 GB Arbeitsspeicher frei. Mit `--load-mode dio` sind es rund 9 GB, bei gleichem oder höherem Tempo.

## Programmieraufgaben mit verdeckten Tests

Zehn kleine Aufgaben, je vier Versuche, geprüft von Tests, die das Modell nie sieht.

| | bestanden |
|---|---|
| 27B | 22 von 40 |
| Qwen4, `presence_penalty` 1,5 | 21 von 40 |
| Qwen4, ohne | 27 von 40 |

27 gegen 22 ist bei 40 Versuchen **kein gesicherter Unterschied**. Die Strafe für Wiederholungen schadet beim Programmieren eher, darum bleibt sie aus.

## Ganze Aufträge

Zwei Agenten bekommen zugleich denselben offenen Plan mit drei Aufgaben (`skripte/vorlage/plan.md`). Nach jeder Aufgabe laufen Tests, dann begutachtet ein Prüfer. Nach zwei erfolglosen Korrekturen bricht der Ablauf ab.

| Durchgang | Prüfer | 27B | Qwen4 |
|---|---|---|---|
| 1 und 2 | ohne Denken | 2 von 2 fertig¹ | 1 von 4 |
| 3 | mit Denken | 0 von 2 in 20 Minuten | 1 von 2 |
| 4 | mit Denken, Umsetzer denkt ab der ersten Korrektur | nicht gemessen | **2 von 2** |

¹ Zwei weitere Läufe des 27B sind ungültig: Eine Testdatei wurde versehentlich in die laufenden Arbeitsordner kopiert.

Einzelheiten je Auftrag: [`rohdaten/auftraege.csv`](rohdaten/auftraege.csv).

### Was wir daraus gelernt haben

1. **Der erste Aufbau war falsch.** Der Testserver lief mit `--reasoning off` und hat damit auch dem Prüfer das Denken abgeschaltet. Qwen4 lehnte daraufhin richtigen Code ab, in einem Fall eine Lösung, die alle 14 verdeckten Tests besteht. Seitdem schaltet das Programm das Denken je Anfrage.
2. **Ohne Denken findet der Umsetzer eigene Fehler schlecht.** Eine verkehrt herum laufende Kreisprüfung überstand zwei Korrekturen. Seitdem denkt er, sobald der erste Versuch nicht reicht. In einer Gegenprobe vom selben fehlerhaften Stand aus kam er mit Denken in einem von zwei Versuchen innerhalb von 400 s ans Ziel, ohne Denken in keinem.

## Ein Plan, zwei Personen

In der Firma kann sich ein Raum einen Plan teilen. Vier unabhängige Aufgaben (`skripte/geteilter-plan/plan.md`), je zwei Läufe:

| | Lauf 1 | Lauf 2 |
|---|---|---|
| eine Person | 411 s | 369 s |
| zwei Personen | 537 s | 361 s |

Erwartet waren mindestens 25 % weniger Zeit. **Das Ziel ist verfehlt.** Zwei Agenten erzeugen zusammen nur rund ein Sechstel mehr Token je Sekunde als einer, und jeder liest seinen Zusammenhang selbst ein. Alle verdeckten Tests bestanden. Zahlen: [`rohdaten/geteilter-plan.csv`](rohdaten/geteilter-plan.csv), Einordnung: [ADR-014](../../docs/assistant/adr/ADR-014-plan-geteilt-im-raum.md).

## Grenzen

- Kleine Stichproben, vor allem bei den ganzen Aufträgen. Sie zeigen Probleme, aber keine genauen Quoten.
- Durchgang 4 gibt es nur mit Qwen4. Ob das 27B davon ebenso profitiert, ist offen.
- In Durchgang 3 und 4 liefen nebenher andere Programme. Die Zeiten sind darum nur grob vergleichbar.
- Beide Modelle sind unterschiedlich stark komprimiert. Verglichen wird, was auf diese Karte passt, nicht die Modelle an sich.
- Gemessen auf einem einzigen Rechner: RX 9070 XT 16 GB (Vulkan), Ryzen 7 9850X3D, 32 GB DDR5-6000, Windows 11, `llama-server` aus Ollama 0.40.26.

## Nachmessen

Braucht Git Bash, Bun, Python und Ollama. Die Modelle kommen aus Umgebungsvariablen.

```bash
export MODELL_27B=… MODELL_QWEN4=… BILDMODUL_QWEN4=…
cd benchmarks/2027-01-qwen4/skripte
SOLO=3 RUNDEN=5 python tempo.py probe qwen4 2 30000 -c 131072 --n-cpu-moe 20 --load-mode dio --lazy-mode on -ot per_layer_token_embd=CPU -b 2048 -ub 2048 --spec-type draft-mtp --spec-draft-n-max 3 --cache-ram 2048
bash server.sh qwen4 &                     # für qualitaet.ts
PP=0 bun qualitaet.ts qwen4-probe 4 2      # danach den Server beenden
bash auftraege.sh qwen4 1 2                # startet den Server selbst
```

`tempo.py` setzt für Qwen4 noch `presence_penalty` 1,5, wie bei den Messungen. `auftraege.sh` benutzt den heutigen Stand des Programms, entspricht also Durchgang 4. `qualitaet.ts` schickt Anfragen ohne Denk-Angabe; für vergleichbare Werte den Server dort mit `--reasoning off` starten.
