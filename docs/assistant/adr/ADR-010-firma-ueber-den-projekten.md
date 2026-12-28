# ADR-010: Die Firma ist eine Ebene über den Projekten
**Status:** vorgeschlagen · 2026-12-28 · gilt mit der Freigabe von `docs/superpowers/plans/2026-12-28-firma-betrieb.md`

## Kontext
- Das Programm hält genau eine Laufzeit und einen Hub für einen Ordner. Ein Ordnerwechsel ersetzt beides.
- Eine Firma umfasst mehrere Projekte. Ihre Aufträge dürfen beim Ordnerwechsel nicht enden.
- Je Ordner darf ein eigenes Programm laufen. Zwei Programme würden sich dieselben Firmendateien überschreiben.

## Entscheidung
1. **Eigener Dienst:** `core/firma/firma.ts` kennt weder Hub noch Oberfläche. Räume, Leute, Warteschlange und Akte liegen in `~/.proletaria/firma/`.
2. **Eigener Stand im Fenster:** Die Firma hat eigene Ereignisse und Nachrichten (`firma_…`), getrennt vom Zustand des offenen Projekts. Der Server verteilt nach diesem Vorsatz.
3. **Ein Programm hat die Firma:** Es nimmt denselben Anspruch wie auf einen Projektordner. Ein zweites zeigt einen Hinweis. Ohne Firma läuft alles Übrige weiter.
4. **Nur im Programm,** nicht mit `proletaria --ui` und nicht im Terminal. Nur das Programm kennt mehrere Ordner.
5. **Vorschläge macht das Modell, Änderungen der Code:** Das Modell nennt Projekte nur mit einer Kennung (`P1`). Pfade kommen immer aus der Liste bekannter Ordner. Übernommen wird erst nach Tobis Ja.

## Folgen
- Mindmap und Büro (Stufen 2 und 4) lesen denselben Stand. Eigene Zustände brauchen sie nicht.
- Der Verlauf eines Auftrags lebt nur bis zum Programmende. Dauerhaft bleiben Bericht, Akte, Notizen und Commits.
