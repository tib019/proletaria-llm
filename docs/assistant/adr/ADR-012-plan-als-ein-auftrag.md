# ADR-012: Ein Plan ist ein Auftrag
**Status:** vorgeschlagen · 2027-01-01 · Punkt 1 gilt nur noch für Pläne an eine Person, siehe [ADR-014](ADR-014-plan-geteilt-im-raum.md)

## Kontext
- Ein Raum der Firma soll einen fertigen Plan mit mehreren Aufgaben übernehmen können.
- Die Aufgaben eines Plans bauen aufeinander auf. Der Plan-Ablauf kann sie schon einzeln umsetzen, prüfen, committen und nach einer Unterbrechung fortsetzen.

## Entscheidung
1. **Ein Plan ist ein Auftrag:** eine Person, ein Workspace, ein Branch, ein Prozess, eine Abnahme. Jede Aufgabe ergibt darin einen eigenen Commit.
2. **Es läuft die angesehene Fassung.** Der Auftrag arbeitet mit einer Kopie. Hat sich die Datei seit dem Ansehen geändert, wird die Übergabe abgelehnt.
3. **Eine korrigierte Fassung gilt erst beim Zurückgeben** und nur, wenn sie ausgewählt wird. Schon committete Aufgaben laufen nicht noch einmal.
4. **Passt die Arbeit bei der Abnahme nicht mehr zum Projekt,** geht kein Commit verloren: Der Branch bleibt, zusammengeführt wird von Hand.

## Alternative
- **Ein Auftrag je Aufgabe.** Bräuchte Abhängigkeiten zwischen Aufträgen und viele Abnahmen. Verworfen.

## Folgen
- Ein langer Plan belegt den einen Platz, bis er fertig ist oder angehalten wird.
