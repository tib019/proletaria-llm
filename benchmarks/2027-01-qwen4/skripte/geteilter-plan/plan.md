# Werkzeugkiste: vier kleine Funktionen

Vier unabhängige Dateien, je mit eigenen Tests.

## Prüfung

```bash
bun run check
bun test
```

---

# T01 – Dauer lesen

Braucht: nichts

Lege `src/dauer.ts` an und exportiere `leseDauer(text: string): number`.

Liest Dauern wie `1h 30m`, `45s`, `2h5m10s` und liefert Sekunden. Einheiten h, m, s, jede höchstens einmal und nur in dieser Reihenfolge, Leerzeichen dazwischen sind egal. Nur ganze Zahlen. Alles andere, auch leerer Text, wirft einen Fehler mit dem Wort „Dauer“.

Schreibe eigene Tests in `test/dauer.test.ts`.

## Commit

```bash
git add src/dauer.ts test/dauer.test.ts
git commit -m "feat: Dauer lesen"
```

---

# T02 – Römische Zahlen

Braucht: nichts

Lege `src/roemisch.ts` an und exportiere `nachRoemisch(zahl: number): string` und `ausRoemisch(text: string): number`.

Wandeln 1 bis 3999 um. `4` wird `IV`, `1994` wird `MCMXCIV`. Zahlen außerhalb oder nicht ganz werfen einen Fehler mit dem Wort „Zahl“. `ausRoemisch` nimmt nur die übliche Schreibweise in Großbuchstaben an, `IIII` oder `IC` werfen einen Fehler mit dem Wort „römisch“.

Schreibe eigene Tests in `test/roemisch.test.ts`.

## Commit

```bash
git add src/roemisch.ts test/roemisch.test.ts
git commit -m "feat: Römische Zahlen"
```

---

# T03 – Text umbrechen

Braucht: nichts

Lege `src/umbruch.ts` an und exportiere `umbrich(text: string, breite: number): string[]`.

Bricht an Leerzeichen um, keine Zeile ist länger als `breite`. Mehrere Leerzeichen zählen wie eines. Wörter, die länger als `breite` sind, werden hart geteilt. Zeilenumbrüche im Text bleiben Umbrüche, eine leere Zeile bleibt als leerer Eintrag. Eine Breite unter 1 wirft einen Fehler mit dem Wort „Breite“.

Schreibe eigene Tests in `test/umbruch.test.ts`.

## Commit

```bash
git add src/umbruch.ts test/umbruch.test.ts
git commit -m "feat: Text umbrechen"
```

---

# T04 – Bereiche zusammenfassen

Braucht: nichts

Lege `src/bereiche.ts` an und exportiere `fasseZusammen(zahlen: number[]): string`.

Macht aus ganzen Zahlen eine kurze Liste: `[1,2,3,5,7,8]` wird `1-3, 5, 7-8`. Reihenfolge und Doppelte in der Eingabe sind egal, die Eingabe bleibt unverändert. Zwei Nachbarn werden auch zum Bereich. Eine leere Liste ergibt leeren Text. Negative Zahlen gehen auch: `[-2,-1]` wird `-2--1`. Nicht ganze Zahlen werfen einen Fehler mit dem Wort „ganz“.

Schreibe eigene Tests in `test/bereiche.test.ts`.

## Commit

```bash
git add src/bereiche.ts test/bereiche.test.ts
git commit -m "feat: Bereiche zusammenfassen"
```
