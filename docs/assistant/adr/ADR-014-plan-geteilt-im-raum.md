# ADR-014: Ein Raum teilt sich einen Plan
**Status:** vorgeschlagen · 2027-01-02 · löst Punkt 1 von [ADR-012](ADR-012-plan-als-ein-auftrag.md) ab, wenn ein Plan an einen Raum geht

## Kontext
- Ein Plan lief bisher bei einer Person, Aufgabe für Aufgabe. Der zweite Platz auf der Karte blieb dabei frei.
- Seit [ADR-013](ADR-013-qwen4-ueber-llama-server.md) arbeiten zwei Agenten zugleich, jeder mit 64k Kontext.

## Entscheidung
1. **Der Plan nennt seine Abhängigkeiten.** `Braucht: T01, T03` oder `Braucht: nichts` je Aufgabe. Ohne eine solche Zeile läuft alles der Reihe nach bei einer Person wie bisher.
2. **Ein Raum teilt auf, eine Person nicht.** Jede Aufgabe geht an die nächste freie Person in deren eigenem Ordner.
3. **Alles kommt in einem Sammelzweig zusammen.** Immer nur eine Person führt zusammen, dann laufen die Prüfbefehle noch einmal. Nur ein grüner Stand rückt den Sammelzweig vor.
4. **Scheitert das Zusammenführen,** fängt die Aufgabe einmal auf dem neuen Stand an. Beim zweiten Mal hält sie an und wartet auf den Nutzer.
5. **Eine Abnahme für den ganzen Plan.**

## Alternativen
- **Alle in einem Ordner.** Die Prüfung der einen sähe halbfertigen Code der anderen. Verworfen.
- **Erst am Ende zusammenführen.** Konflikte fielen spät auf, und spätere Aufgaben könnten nicht auf früheren aufbauen. Verworfen.

## Nachweis
Ein Plan mit vier unabhängigen Aufgaben, Qwen4, echte Prozesse, je zwei Läufe ([Rohdaten](../../../benchmarks/2027-01-qwen4/rohdaten/geteilter-plan.csv)):

| | Lauf 1 | Lauf 2 | Mittel |
|---|---|---|---|
| eine Person | 411 s | 369 s | 390 s |
| Raum mit zwei Personen | 537 s | 361 s | 449 s |

**Das Ziel von 25 % weniger Zeit ist verfehlt, ein Gewinn ist nicht belegt.** Alle vier Läufe wurden fertig, alle verdeckten Tests bestanden, kein Konflikt.

Der Grund ist die Karte: Allein erzeugt ein Agent 71 bis 74 Token/s, zu zweit jeder nur noch 41 bis 43, zusammen also rund ein Sechstel mehr. Dazu liest jede Person den Zusammenhang neu ein. Der langsame Lauf erzeugte außerdem gut die Hälfte mehr Text, vor allem weil die Prüfer länger dachten. Solche Schwankungen sind größer als der mögliche Gewinn.

## Folgen
- Auf einer einzelnen Karte lohnt sich das Aufteilen nicht wegen des Tempos. Es hilft erst mit mehr Rechenleistung oder wenn Einrichten und Prüfbefehle den größten Teil der Zeit brauchen.
- Zwei Aufgaben mit derselben Commit-Nachricht lehnt das Programm ab. Daran erkennt es, was schon erledigt ist.
- Aufgaben, die dieselben Dateien ändern, sollten sich per `Braucht:` aufeinander beziehen, sonst drohen Konflikte.
- Prüfbefehle mit festem Port oder gemeinsamer Datenbank brauchen „Prüfungen nur einzeln“ in den Projekteinstellungen.
