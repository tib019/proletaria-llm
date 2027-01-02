# Firma: mehrere Plätze

Die Firma arbeitet bisher immer nur einen Auftrag ab. Die Warteschlange kann schon mehrere Plätze, aber niemand stellt sie ein, und nach einer Pause startet nur ein Auftrag. Danach legt `firmaSlots` in `~/.proletaria/settings.json` fest, wie viele Aufträge zugleich laufen. Ohne Angabe bleibt es bei einem.

## Regeln für jede Aufgabe

- Der Code steht vollständig da und ist ausprobiert. Übernimm ihn wörtlich, ändere sonst nichts und baue keiner späteren Aufgabe vor.
- „Suche“ und „Ersetze durch“: genau diese Stelle mit `edit` ändern. „Neue Datei“ mit `write` anlegen. „Ans Ende“: unten anfügen, nichts löschen.
- Zuerst alle Änderungen der Aufgabe machen, dann einmal `run_checks`.
- Schlägt etwas fehl, vergleiche deine Datei zuerst Zeile für Zeile mit der Aufgabe.

## Prüfung

```bash
bun run --cwd proletariallm check
bun --cwd=proletariallm test test/firma test/ui/firma
```

---

# P01 – Alle freien Plätze füllen

Suche in `proletariallm/src/core/firma/firma.ts`:

```ts
  pausiert: boolean;
}
```

Ersetze durch:

```ts
  pausiert: boolean;
  /** So viele Aufträge laufen höchstens gleichzeitig */
  plaetze: number;
}
```

Suche in `proletariallm/src/core/firma/firma.ts`:

```ts
  start: StartWorker;
```

Ersetze durch:

```ts
  start: StartWorker;
  /** So viele Aufträge dürfen gleichzeitig laufen, Standard 1 */
  slots?: number;
```

Suche in `proletariallm/src/core/firma/firma.ts`:

```ts
    this.queue = new JobQueue(join(deps.root, "auftraege.json"));
```

Ersetze durch:

```ts
    this.queue = new JobQueue(join(deps.root, "auftraege.json"), deps.slots);
```

Suche in `proletariallm/src/core/firma/firma.ts`:

```ts
denkt: this.thinking, pausiert: this.paused };
```

Ersetze durch:

```ts
denkt: this.thinking, pausiert: this.paused, plaetze: this.queue.slots };
```

Suche in `proletariallm/src/core/firma/firma.ts`:

```ts
  /** Füllt den freien Platz. Aufrufen
```

Ersetze durch:

```ts
  /** Füllt alle freien Plätze. Aufrufen
```

Suche in `proletariallm/src/core/firma/firma.ts`:

```ts
async (job) => { if (job) await this.work(job); });
```

Ersetze durch:

```ts
async (job) => {
      if (!job) return;
      // Ist noch ein Platz frei, holt der nächste Aufruf den nächsten Auftrag
      this.kick();
      await this.work(job);
    });
```

Ans Ende von `proletariallm/test/firma/firma.test.ts`:

```ts
test("zwei Plätze: nach der Pause starten beide, der dritte wartet auf einen freien", async () => {
  const { firma, runs, run, wait } = await office([{ id: "eins", projekt: "P1", stellen: [{ rolle: "entwickler", anzahl: 3 }] }], { slots: 2 });
  expect((await firma.view()).plaetze).toBe(2);
  firma.pause(true);
  const people = (await firma.view()).agenten;
  for (const person of people) await firma.assign(person.id, `Auftrag für ${person.name}`);
  firma.pause(false);
  const first = await run(2);
  await Bun.sleep(100);
  expect(runs).toHaveLength(2);
  expect(new Set(runs.map((r) => r.order.workspace)).size).toBe(2);
  const waiting = (await firma.view()).auftraege.find((job) => job.status === "wartet")!;
  first.end("done");
  await run(3);
  await wait(waiting.id, "arbeitet");
  await firma.close();
});
```

## Commit

```bash
git add proletariallm/src/core/firma/firma.ts proletariallm/test/firma/firma.test.ts
git commit -m "feat(firma): alle freien Plätze füllen"
```

---

# P02 – Plätze einstellen

Suche in `proletariallm/src/config/settings.ts`:

```ts
  /** Zusatz zum System-Prompt */
```

Ersetze durch:

```ts
  /** Gleichzeitige Aufträge der Firma, 1 bis 4 (Standard 1). Gilt nur aus ~/.proletaria/settings.json */
  firmaSlots?: number;
  /** Zusatz zum System-Prompt */
```

Suche in `proletariallm/src/config/settings.ts`:

```ts
export function settingsFiles(cwd: string): string[] {
```

Ersetze durch:

```ts
/** Alles außer 2, 3 und 4 heißt: ein Platz. */
export const firmaSlots = (settings?: ProletariaSettings): number =>
  [2, 3, 4].includes(settings?.firmaSlots as number) ? settings!.firmaSlots! : 1;

export function settingsFiles(cwd: string): string[] {
```

Suche in `proletariallm/src/client/desktop/firma.ts`:

```ts
import { join } from "node:path";
```

Ersetze durch:

```ts
import { dirname, join } from "node:path";
```

Suche in `proletariallm/src/client/desktop/firma.ts`:

```ts
import { ensureTrust } from "@/core/app/trust";
```

Ersetze durch:

```ts
import { firmaSlots, readJson, type ProletariaSettings } from "@/config/settings";
import { ensureTrust } from "@/core/app/trust";
```

Suche in `proletariallm/src/client/desktop/firma.ts`:

```ts
      const desk = new FirmaDesk((hooks) => new Firma({
        ...hooks, root, projects
```

Ersetze durch:

```ts
      const slots = firmaSlots(await readJson<ProletariaSettings>(join(dirname(root), "settings.json")));
      const desk = new FirmaDesk((hooks) => new Firma({
        ...hooks, root, slots, projects
```

Suche in `proletariallm/src/client/web/ui/Firma.tsx`:

```tsx
Es arbeitet immer nur eine Person, weil es nur eine Grafikkarte gibt. <button
```

Ersetze durch:

```tsx
{view.plaetze > 1 ? `Bis zu ${view.plaetze} Personen arbeiten gleichzeitig.` : "Es arbeitet immer nur eine Person, weil es nur eine Grafikkarte gibt."} <button
```

Suche in `proletariallm/README.md`:

```md
Es arbeitet immer nur eine Person, weil sich alle eine Grafikkarte teilen. Die übrigen Aufträge warten. Jede
```

Ersetze durch:

```md
Ohne weitere Einstellung arbeitet immer nur eine Person, weil sich alle eine Grafikkarte teilen. Die übrigen Aufträge warten.
Mit `"firmaSlots": 2` (höchstens 4) in `~/.proletaria/settings.json` arbeiten mehrere zugleich. Das geht nur mit llama.cpp und `-np 2`,
`contextTokens` ist dann das Fenster je Platz. Danach das Programm neu starten. Jede
```

Neue Datei `proletariallm/test/firma/plaetze.test.ts`:

```ts
import { expect, test } from "bun:test";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { openFirma } from "@/client/desktop/firma";
import type { FolderSwitch } from "@/client/desktop/app";
import type { FirmaDesk } from "@/client/web/firma";
import { firmaSlots } from "@/config/settings";
import { tempDir } from "../helpers";

test("Plätze: nur 2 bis 4 gelten, alles andere ist einer", () => {
  const slots = (value: unknown) => firmaSlots({ firmaSlots: value as number });
  expect([2, 3, 4].map(slots)).toEqual([2, 3, 4]);
  expect([undefined, 0, 1, 5, 2.5, -1, "2", null].map(slots)).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
  expect(firmaSlots(undefined)).toBe(1);
});
test("die Firma liest ihre Plätze neben dem eigenen Ordner", async () => {
  const home = await tempDir("plm-plaetze-");
  const open = async () => {
    let office: { desk?: FirmaDesk; hinweis?: string } = {};
    const app = { useFirma: (next: typeof office) => { office = next; }, idle: true } as unknown as FolderSwitch;
    await openFirma(app, { env: {}, address: "x", root: join(home, "firma"), claim: async () => ({ publish: async () => undefined, release: async () => undefined }) });
    const plaetze = office.desk?.snapshot().view.plaetze;
    await office.desk?.close();
    return plaetze;
  };
  expect(await open()).toBe(1);
  await writeFile(join(home, "settings.json"), JSON.stringify({ firmaSlots: 3 }));
  expect(await open()).toBe(3);
});
```

## Commit

```bash
git add proletariallm/src/config/settings.ts proletariallm/src/client/desktop/firma.ts proletariallm/src/client/web/ui/Firma.tsx proletariallm/README.md proletariallm/test/firma/plaetze.test.ts
git commit -m "feat(firma): Zahl der Plätze einstellbar"
```
