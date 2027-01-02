# Firma: mehrere Personen an einem Plan

Stand 02.01.2027, geprüft gegen `main` (e309afc). Entwurf aus dem Gespräch mit Tobi.

## Worum es geht

Ein Plan läuft heute Aufgabe für Aufgabe durch eine Person, auch wenn Aufgaben nichts miteinander zu tun haben. Künftig teilen sich mehrere Personen eines Raums einen Plan.

**Von Tobi vorgegeben**

- Die Firma betreibt Agenten parallel, lokal auf der RX 9070 XT.
- Mehr Tempo als die bisherigen 36 Token/s und mehr Kontext.
- Aufgeteilt wird über die Firma: mehrere Personen teilen sich einen Plan, jede im eigenen Ordner.

Alles Weitere sind Vorschläge und als solche änderbar.

## Ziele

- Unabhängige Aufgaben eines Plans laufen gleichzeitig.
- Tobi nimmt weiterhin einmal ab, den ganzen Plan.
- Im Büro ist zu sehen, wer an welcher Aufgabe sitzt und worauf eine wartende Aufgabe wartet.
- Ein Plan mit vier unabhängigen Aufgaben ist mit zwei Personen mindestens 25 % schneller fertig als mit einer.

**Nicht dabei**

- Das Modell zerlegt keine Pläne von selbst. Was parallel laufen darf, steht im Plan.
- Aufteilen im Terminal (`--plan`) und im Chat. Dort läuft ein Plan wie bisher.
- Verschiedene Modelle je Rolle.
- Den Modellserver startet das Programm noch nicht selbst.

**Darf nicht passieren**

- Ein bestehender Plan verhält sich plötzlich anders.
- Arbeit geht verloren, weil zwei Personen dieselbe Datei ändern.
- Der gemeinsame Stand ist rot, und andere bauen darauf auf.

## Wege

| Weg | Dafür | Dagegen |
|---|---|---|
| **Über die Firma** (gewählt) | nutzt Warteschlange, Arbeitsordner und Prozesse, die es gibt; im Büro sichtbar | Verteilen und Zusammenführen sind neu |
| Im Plan-Ablauf | geht auch ohne Firma | im Büro nur eine Person sichtbar, zweite Warteschlange neben der ersten |
| Nur ganze Aufträge zugleich | kaum Aufwand | ein einzelner Plan wird nicht schneller |

Tobi hat den ersten Weg gewählt.

## Grundlage: Plätze

Zuerst kommt der fertige Umbau `2027-01-01-firma-plaetze.md`: `firmaSlots` legt fest, wie viele Aufträge zugleich laufen. Plätze gelten für die ganze Firma, nicht je Plan.

## Abhängigkeiten im Plan

Eine Zeile im Text der Aufgabe, außerhalb von Codeblöcken:

```md
# T03 – Suche
Braucht: nichts

# T04 – Suche in der Oberfläche
Braucht: T01, T03
```

- **Ohne diese Zeile** braucht eine Aufgabe alle vorherigen. Alte Pläne laufen also unverändert der Reihe nach.
- Unbekannte Kennungen, Kreise und doppelte Aufgabenkennungen sperren die Übergabe mit einem Grund, den die Planansicht zeigt.
- Zwei Aufgaben, deren Dateien aus `git add` sich überschneiden, laufen nie gleichzeitig. Dasselbe gilt für eine Aufgabe ohne Dateiliste.
- Der Auftrag an den Umsetzer enthält wie bisher nur seine Aufgabe und die Regeln des Plans.

## Ablauf

1. **Übergeben.** Geht ein Plan an einen *Raum* und nennt er mindestens eine `Braucht:`-Zeile, wird er geteilt. Geht er an eine *Person*, bleibt alles wie heute.
2. **Sammelzweig.** Der geteilte Plan bekommt einen eigenen Branch und Ordner. Er gehört dem Raum und belegt keinen Platz.
3. **Verteilen.** Sobald ein Platz und eine Person frei sind, bekommt sie die erste Aufgabe in Planreihenfolge, deren Voraussetzungen im Sammelzweig liegen. Tester bauen nicht mit.
4. **Arbeiten.** Jede Person hat für diesen Plan einen eigenen Ordner. Vor jeder Aufgabe wird er auf den Stand des Sammelzweigs gesetzt. Umsetzen, Prüfen und Begutachten laufen wie heute, mit höchstens zwei Korrekturen.
5. **Zusammenführen.** Ist die Aufgabe bestanden, holt die Person den Sammelzweig in ihren Ordner. Hat er sich seitdem bewegt, laufen dort alle Prüfbefehle noch einmal. Erst wenn sie grün sind, rückt der Sammelzweig vor. Das geschieht immer nur für eine Aufgabe zugleich, der Sammelzweig ist damit nie rot.
6. **Abnehmen.** Liegen alle Aufgaben im Sammelzweig, steht der Plan auf „zur Abnahme“. Die Abnahme ins Projekt funktioniert wie heute.

```
Sammelzweig  ──T01────────T03──T02──────T04──▶ zur Abnahme
Jonna          └─T01─┘ └──T02──────┘
Malik                  └─T03──┘         └─T04─┘
```

Der Arbeitsprozess je Auftrag bleibt (ADR-011). Er bekommt zusätzlich die Kennung der einen Aufgabe, der Plan-Ablauf kann Bereiche schon heute auswählen.

## Wenn etwas schiefgeht

| Fall | Was geschieht |
|---|---|
| Konflikt beim Zusammenführen | Die Aufgabe beginnt einmal neu auf dem aktuellen Stand und bekommt die alte Lösung als Vorlage. Beim zweiten Mal hält sie an. |
| Prüfungen nach dem Zusammenführen rot | Zählt als Korrektur: Die Ausgabe geht an dieselbe Person zurück. |
| Aufgabe scheitert nach zwei Korrekturen | Unabhängige Aufgaben laufen weiter. Was darauf aufbaut, wartet. Ist sonst nichts mehr zu tun, steht der Plan auf „gescheitert“ und nennt die Aufgabe. |
| Tobi gibt zurück | Der Hinweis gilt der gescheiterten Aufgabe. Fertige Aufgaben laufen nicht noch einmal. |
| Tobi hält den Plan an | Alle Personen dieses Plans halten an. Fortsetzen nimmt jede halbe Aufgabe wieder auf. |
| Programm beendet | Wie heute: Nach dem Start steht der Plan auf „angehalten“. |
| Person entlassen | Nicht möglich, solange sie an einer Aufgabe arbeitet. Danach übernimmt jemand anderes. |
| Plan verworfen | Alle Ordner und Zweige dieses Plans verschwinden. |

## Was man sieht

In der Firmenliste bleibt ein geteilter Plan *eine* Zeile. Geöffnet zeigt er seine Aufgaben:

```
Plan: Werkstatt                       2 von 4 fertig · 2 arbeiten
  ✔ T01 Abhängigkeiten                Jonna
  ● T02 Rückgängig                    Jonna · prüft · Korrektur 1
  ● T03 Suche                         Malik · arbeitet
  ○ T04 Suche in der Oberfläche       wartet auf T03
```

Ein Klick auf eine laufende Aufgabe öffnet den Verlauf dieser Person. Vor der Übergabe zeigt die Planansicht je Aufgabe „braucht …“, damit klar ist, was parallel läuft.

## Annahmen und Grenzen

- **Gleichzeitige Prüfungen:** Zwei Personen starten Tests zur selben Zeit. Benutzt ein Projekt feste Ports, stören sie sich. Dafür gibt es je Projekt den Schalter „Prüfungen nur einzeln“, Standard aus.
- **Einrichten** läuft je Person und Plan einmal, und noch einmal, wenn eine Lockdatei sich geändert hat.
- **Der Prüfer irrt sich.** In den Messungen vom 02.01.2027 schlug er einmal falschen Alarm und übersah zweimal einen Fehler. Deshalb entscheidet beim Zusammenführen nur, was die Prüfbefehle sagen. Ein Knopf „Einwand verwerfen“ wäre ein eigener Schritt.
- **Akte:** Jede Aufgabe zählt bei der Person, die sie gebaut hat.

## Messwerte, auf denen das beruht

Zwei Agenten schaffen mit Qwen4 zusammen etwa 98 Token/s, einer allein 74. Dazu kommt die Zeit, in der Prüfbefehle auf der CPU laufen und der andere Agent die Karte für sich hat. 25 % weniger Gesamtzeit sind daher ein vorsichtiges Ziel.

## Reihenfolge

| Stufe | Inhalt | Abnahme |
|---|---|---|
| 1 | Plätze (fertiger Plan) | zwei Aufträge laufen zugleich |
| 2 | `Braucht:` lesen, prüfen, in der Planansicht zeigen | alte Pläne unverändert, Kreis wird abgelehnt |
| 3 | Sammelzweig, Verteilen, Zusammenführen | vier Aufgaben, zwei Personen, ein grüner Sammelzweig; Konflikt, roter Stand, Anhalten und Neustart sind getestet |
| 4 | Aufgabenliste im geteilten Plan | wer, woran, worauf gewartet wird |

Dazu gehört eine ADR, die ADR-012 in Punkt 1 ablöst: eine Abnahme bleibt, eine Person nicht.

## Was der Umsetzende entscheidet

Wie ein geteilter Plan und seine Teile in `auftraege.json` stehen, Namen von Zweigen und Ordnern, und wie das Vorrücken des Sammelzweigs gesperrt wird. Alte `auftraege.json` müssen lesbar bleiben.
