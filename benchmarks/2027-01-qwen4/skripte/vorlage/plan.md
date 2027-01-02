# Werkstatt: Abhängigkeiten, Rückgängig, Suche

Das Aufgabenbrett in `src/board.ts` bekommt drei Erweiterungen. Bestehendes Verhalten bleibt. Schreibe zu jeder Aufgabe eigene Tests.

## Prüfung

```bash
bun run check
bun test
```

---

# T01 – Abhängigkeiten zwischen Karten

`Board` in `src/board.ts` bekommt:

- `block(id, by)`: Karte `id` wartet auf Karte `by`. Doppeltes Eintragen ändert nichts. Unbekannte Karten werfen den üblichen Fehler.
- Entstünde ein Kreis, auch über mehrere Karten oder mit sich selbst, wirft `block` einen Fehler mit dem Wort „Kreis“ und ändert nichts.
- `unblock(id, by)` nimmt die Abhängigkeit zurück. Gibt es sie nicht, passiert nichts.
- `move(id, "arbeit")` und `move(id, "fertig")` werfen einen Fehler mit dem Wort „wartet“, solange eine Karte aus `blockedBy` nicht fertig ist.
- `remove(id)` entfernt die Karte auch aus `blockedBy` aller anderen.

## Commit

```bash
git add src/board.ts test/block.test.ts
git commit -m "feat: Abhängigkeiten zwischen Karten"
```

---

# T02 – Rückgängig und Wiederholen

`Board` in `src/board.ts` bekommt `undo(): boolean` und `redo(): boolean`. Sie nehmen die letzte Änderung zurück oder stellen sie wieder her und melden, ob es etwas zu tun gab.

- Es gilt für `add`, `move`, `remove`, `block` und `unblock`.
- Aufrufe, die einen Fehler werfen oder nichts ändern, zählen nicht als Änderung.
- Eine neue Änderung nach `undo` verwirft das Wiederholbare.
- Höchstens 100 Schritte werden gemerkt.
- Nach `undo` eines `add` bekommt die nächste Karte trotzdem eine neue, nie vergebene Nummer.

## Commit

```bash
git add src/board.ts test/undo.test.ts
git commit -m "feat: Rückgängig und Wiederholen"
```

---

# T03 – Suche

Neue Datei `src/search.ts` mit `search(cards: Card[], query: string): Card[]`. Die Anfrage besteht aus Teilen, getrennt durch Leerraum. Eine Karte passt, wenn alle Teile passen.

- Ein Wort passt, wenn es im Titel vorkommt, ohne Rücksicht auf Groß- und Kleinschreibung.
- `"zwei Wörter"` in Anführungszeichen gilt als ein Teil.
- `#tag` verlangt genau dieses Schlagwort, ohne Rücksicht auf Groß- und Kleinschreibung.
- `status:arbeit` verlangt den Status. Ein unbekannter Status wirft einen Fehler.
- `ist:wartet` verlangt, dass mindestens eine Karte aus `blockedBy` in `cards` liegt und nicht fertig ist.
- Ein `-` direkt vor einem Teil kehrt ihn um, auch vor Anführungszeichen, `#tag`, `status:` und `ist:`.
- Eine leere Anfrage liefert alle Karten. Die Reihenfolge bleibt.

## Commit

```bash
git add src/search.ts test/search.test.ts
git commit -m "feat: Suche"
```
