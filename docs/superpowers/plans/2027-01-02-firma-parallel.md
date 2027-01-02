# Firma: mehrere Personen an einem Plan – Bauplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mehrere Personen eines Raums bauen unabhängige Aufgaben eines Plans gleichzeitig, Tobi nimmt einmal ab.

**Architecture:** Ein geteilter Plan ist ein Sammelauftrag (`geteilt`) mit eigenem Branch und je offener Aufgabe ein Teilauftrag (`teil`). Die Warteschlange vergibt Teile an freie Personen. Ein Teil wird im Arbeitsprozess der Person gebaut, holt dort den Sammelzweig ein, prüft erneut, und der Hauptprozess rückt den Sammelzweig per Fast-Forward vor.

**Tech Stack:** Bun, TypeScript, React, git worktree. Keine neuen Abhängigkeiten.

**Spec:** `docs/superpowers/specs/2027-01-02-firma-parallel-design.md`

## Global Constraints

- Voraussetzung: `docs/superpowers/plans/2027-01-01-firma-plaetze.md` (P01, P02) ist umgesetzt.
- Pläne ohne `Braucht:` und Pläne an eine Person laufen genau wie bisher.
- Alte `auftraege.json` bleiben lesbar. Neue Felder sind optional.
- Der Sammelzweig rückt nur per Fast-Forward und nur nach grünen Prüfbefehlen vor.
- Höchstens 2 Korrekturen je Aufgabe (`MAX_FIXES`), höchstens 1 Neustart nach dem Zusammenführen.
- Oberfläche, Fehlermeldungen und Kommentare auf Deutsch, Stil wie im umgebenden Code. Nichts wird gepusht.

## Prüfung

```bash
bun run --cwd proletariallm check
bun --cwd=proletariallm test test/firma test/ui/firma test/ui/plan
```

## Review Focus

- Programm wird beendet, während eine Person zusammenführt: Nach dem Neustart ist der Sammelzweig unverändert oder vollständig vorgerückt (T05).
- Zwei Teile werden im selben Moment fertig: Der zweite holt den Stand des ersten ein, keiner überschreibt (T04, T05).
- Eine Person hat eine gescheiterte Aufgabe und bekommt die nächste: Ihre halbe Arbeit liegt als Diff vor und mischt sich nicht ein (T05).
- Der Raum hat nur eine Person oder nur einen Platz: Der geteilte Plan läuft der Reihe nach durch statt zu hängen (T03).
- `Braucht:` steht in einem Codeblock oder nennt eine schon committete Aufgabe: Das eine zählt nicht, das andere gilt als erfüllt (T01, T05).

## Dateien

| Datei | Aufgabe |
|---|---|
| `src/core/plan/needs.ts` (neu) | Abhängigkeiten berechnen und prüfen |
| `src/core/firma/share.ts` (neu) | Wer bekommt welches Teil, Stand des Sammelauftrags; ohne Ein- und Ausgabe |
| `src/core/firma/integrate.ts` (neu) | Sammelzweig einholen und prüfen, läuft im Arbeitsprozess |
| `src/core/firma/lock.ts` (neu) | Sperre „Prüfungen nur einzeln“ zwischen Prozessen |
| `queue.ts`, `workspace.ts`, `protocol.ts`, `process.ts`, `worker.ts`, `firma.ts` | erweitern |
| `ui/FirmaShared.tsx` (neu) | Aufgabenliste eines geteilten Plans |

Alle Pfade unten beginnen mit `proletariallm/`.

---

# T01 – `Braucht:` lesen und prüfen

**Interfaces**
- Produces in `src/core/plan/parse.ts`: `PlanTask.braucht?: string[]` (`undefined`: keine Zeile, `[]`: „nichts“)
- Produces in `src/core/plan/needs.ts`: `planNeeds(tasks: PlanTask[]): { needs: Record<string, string[]>; teilbar: boolean; error?: string }`
- Produces in `src/core/plan/overview.ts`: `PlanOverview.tasks[].braucht: string[]`, `PlanOverview.teilbar: boolean`, `PlanOverview.needsError: string | null`

- [ ] **Schritt 1: Tests in `test/firma/needs.test.ts`.** Hilfe `plan(...bodies)` baut T01, T02, … mit `git add <id>.txt`.

| Test | Erwartung |
|---|---|
| ohne Zeile braucht jede Aufgabe alle vorherigen | `{ T01: [], T02: ["T01"], T03: ["T01","T02"] }`, `teilbar: false` |
| `Braucht: nichts` bei T02, `Braucht: T01, T02` bei T03 | `{ T01: [], T02: [], T03: ["T01","T02"] }`, `teilbar: true` |
| Zeile im Codeblock zählt nicht | `braucht` ist `undefined` |
| `Braucht: T09` | `error` enthält „T09“ |
| T01 braucht T02, T02 braucht T01 | `error` enthält „Kreis“ |
| T01 zweimal im Plan, eine `Braucht:`-Zeile | `error` enthält „doppelt“ |
| `Braucht: erst mal schauen` | `error` enthält „Braucht“ |
| T01 zweimal, keine `Braucht:`-Zeile | kein `error` (alter Plan) |

- [ ] **Schritt 2:** `bun --cwd=proletariallm test test/firma/needs.test.ts`, erwartet: FAIL, Modul fehlt.
- [ ] **Schritt 3: Umsetzen.** Die Zeile wird mit `scan` außerhalb von Codeblöcken gesucht: `/^Braucht:\s*(.+)$/`. Groß- und Kleinschreibung der Kennungen egal, gespeichert wird die Schreibweise der Überschrift.
- [ ] **Schritt 4:** `inspectPlan` füllt die neuen Felder. In `test/ui/plan-overview.test.ts` ein Fall mit `teilbar: true` und einer mit `needsError`.
- [ ] **Schritt 5:** Prüfung grün, dann committen.

```bash
git add proletariallm/src/core/plan proletariallm/test/firma/needs.test.ts proletariallm/test/ui/plan-overview.test.ts
git commit -m "feat(plan): Abhängigkeiten zwischen Aufgaben lesen"
```

---

# T02 – Abhängigkeiten in der Planansicht

**Interfaces**
- Consumes: `PlanOverview.tasks[].braucht`, `teilbar`, `needsError` aus T01

- [ ] **Schritt 1: Tests in `test/ui/firma-plan.test.tsx`.** `PlanFacts` zeigt bei `teilbar` je Aufgabe „braucht T01, T03“ oder „sofort“, sonst nichts davon. `PlanOffer` mit `needsError` zeigt den Text und hat einen gesperrten Knopf.
- [ ] **Schritt 2:** Test laufen lassen, erwartet: FAIL.
- [ ] **Schritt 3: Umsetzen** in `src/client/web/ui/FirmaPlan.tsx`. Ist `an` ein Raum und der Plan teilbar, steht unter den Aufgaben: „Der Raum teilt sich diesen Plan.“ `PlanOffer` bekommt dafür `shared: boolean`, `RoomPlans` bekommt `raum: boolean`.
- [ ] **Schritt 4:** Prüfung grün, dann committen.

```bash
git add proletariallm/src/client/web/ui/FirmaPlan.tsx proletariallm/src/client/web/ui/Firma.tsx proletariallm/test/ui/firma-plan.test.tsx
git commit -m "feat(firma): Abhängigkeiten vor der Übergabe zeigen"
```

---

# T03 – Teile vergeben

**Interfaces**
- Produces in `src/core/firma/queue.ts`:
  - `interface PlanTeil { von: string; aufgabe: string; titel: string; braucht: string[]; dateien: string[] }`
  - `Job.geteilt?: true`, `Job.teil?: PlanTeil`, `JobDetails.neustarts?: number`
  - `JobQueue.next(pick?: (job: Job, jobs: Job[], busy: ReadonlySet<string>) => string | undefined): Promise<Job | undefined>` setzt `agent` auf das Ergebnis. Ohne `pick` wie bisher.
- Produces in `src/core/firma/share.ts`:
  - `pickFor(staff: Agent[]): (job: Job, jobs: Job[], busy: ReadonlySet<string>) => string | undefined`
  - `sharedState(parts: Job[]): { status: JobStatus; stand: PlanStand; bericht?: string }`

Regeln für `pickFor`:
1. Gewöhnlicher Auftrag: seine Person, wenn sie nicht `busy` ist. Sammelauftrag: nie.
2. Teil: nur, wenn der Sammelauftrag `wartet` oder `arbeitet`, alle `braucht` mit Status `fertig` oder ohne Teil sind (schon committet), und kein aktives Teil desselben Plans sich in `dateien` überschneidet. Leere `dateien` überschneiden sich mit allem. Ordner überschneiden sich mit ihrem Inhalt.
3. Hat das Teil schon eine Person, dann nur sie. Sonst die erste freie im Raum, die kein Tester ist.

Regeln für `sharedState`, in dieser Reihenfolge: ein Teil aktiv → `arbeitet`; alle `fertig` → `zur_abnahme`; eines `angehalten` → `angehalten`; eines `wartet` und seine Voraussetzungen erfüllt → `wartet`; sonst `gescheitert` mit `bericht` „T02 ist gescheitert:\n…“.

- [ ] **Schritt 1: Tests in `test/firma/share.test.ts`**, je Regel einer, dazu:
  - zwei freie Personen, T01 und T02 ohne Abhängigkeit, 2 Plätze: zwei Aufrufe von `next` liefern T01 und T02 mit verschiedenen `agent`, der dritte `undefined`
  - der Sammelauftrag mit Status `arbeitet` belegt keinen Platz
  - eine einzige Person: erst T01, nach `fertig` T02
  - nur `src/a.ts` gegen `src`: überschneidet sich; `src/a.ts` gegen `src/ab.ts`: nicht
  - eine `auftraege.json` ohne neue Felder wird geladen und vergeben wie bisher
- [ ] **Schritt 2:** Test laufen lassen, erwartet: FAIL.
- [ ] **Schritt 3: Umsetzen.** In `next` zählen Aufträge mit `geteilt` weder als aktiv noch als `busy`.
- [ ] **Schritt 4:** Prüfung grün, dann committen.

```bash
git add proletariallm/src/core/firma/queue.ts proletariallm/src/core/firma/share.ts proletariallm/test/firma/share.test.ts
git commit -m "feat(firma): Aufgaben eines Plans an freie Personen vergeben"
```

---

# T04 – Eine Aufgabe bauen und den Sammelzweig einholen

**Interfaces**
- Produces in `src/core/firma/protocol.ts`:
  - `WorkOrder.aufgabe?: string`, `WorkOrder.sammelzweig?: string`
  - `WorkerEvent` zusätzlich `{ type: "bereit" }` und `{ type: "eingeholt"; ok: boolean; grund?: "konflikt" | "rot"; text?: string }`
- Produces in `src/core/firma/process.ts`: `Worker.go(): void`, schreibt `weiter\n` in die Eingabe
- Produces in `src/core/firma/worker.ts`: `runWorkOrder(order, emit, signal, go?: Promise<void>)`
- Produces in `src/core/firma/integrate.ts`: `integrate(options: { workspace: string; sammelzweig: string; checks: string[]; run(command: string, cwd: string): Promise<{ ok: boolean; output: string }> }): Promise<{ ok: true } | { ok: false; grund: "konflikt" | "rot"; text: string }>`
- Produces in `src/core/firma/workspace.ts`:
  - `createWorkspace(options: { repo; root; agent; job; from?: string })`: mit `from` beginnt der Branch dort und `target` ist `from`
  - `startFrom(ws: Workspace, ref: string): Promise<void>`: setzt Branch und Ordner hart auf `ref`, ignorierte Dateien bleiben
  - `advance(collector: Workspace, branch: string): Promise<boolean>`: `merge --ff-only` im Ordner des Sammelzweigs, `false`, wenn das nicht geht
- Consumes: `services.runPlan({ range })`. In `src/core/app/runtime.ts` wird `runCommand` zusätzlich als `services.runCheck(command, cwd)` angeboten.

Ablauf im Arbeitsprozess, wenn `sammelzweig` gesetzt ist: `runPlan` nur mit `range: aufgabe` → `bereit` senden → auf `go` oder Abbruch warten → `integrate` → `eingeholt` senden → bei Erfolg Notizen → `ende`. Scheitert das Einholen, ist `outcome` `failed`. Ist der Sammelzweig schon enthalten, laufen die Prüfbefehle nicht noch einmal.

- [ ] **Schritt 1: Tests in `test/firma/integrate.test.ts`** mit echten Repos aus `model.ts`:
  - unveränderter Sammelzweig: `{ ok: true }`, `run` wird nie gerufen
  - fremder Commit in anderer Datei: beide Dateien da, jeder Prüfbefehl lief einmal
  - beide ändern `a.txt`: `grund: "konflikt"`, `text` nennt `a.txt`, kein offener Merge bleibt zurück
  - Prüfbefehl rot: `grund: "rot"`, `text` enthält Befehl und Ausgabe
  - `advance` rückt vor; nach einem fremden Commit im Sammelzweig gibt es `false` und ändert nichts
  - `startFrom` verwirft Offenes und lässt `node_modules/x` stehen
- [ ] **Schritt 2: Tests in `test/firma/worker.test.ts`** mit `fakeModel`: Ein Plan mit T01 und T02 und `aufgabe: "T02"` committet nur T02. Die Ereignisse kommen als `bereit`, `eingeholt`, `ende`. Ohne `go` bleibt es bei `bereit`, ein Abbruch endet mit `stopped`.
- [ ] **Schritt 3:** Tests laufen lassen, erwartet: FAIL.
- [ ] **Schritt 4: Umsetzen.** `workerMain` liest Zeilen, `stop` bricht ab, `weiter` löst `go` ein. Commits beim Zusammenführen laufen mit `--no-edit --no-verify`, denn geprüft wird danach.
- [ ] **Schritt 5:** Prüfung grün, dann committen.

```bash
git add proletariallm/src/core/firma proletariallm/src/core/app/runtime.ts proletariallm/src/runtime/tools proletariallm/test/firma
git commit -m "feat(firma): Aufgabe einzeln bauen und Sammelzweig einholen"
```

---

# T05 – Der geteilte Plan in der Firma

**Interfaces**
- Consumes: alles aus T01, T03, T04
- Produces: `Firma.assignPlan` liefert beim Teilen den Sammelauftrag. `FirmaView.auftraege` enthält auch die Teile.

Verhalten in `src/core/firma/firma.ts`:
- **Übergeben:** `an` ist ein Raum und der Plan `teilbar`: ein Sammelauftrag (`geteilt`, `agent: ""`, eigener Workspace unter `workspaces/plan/<id>`) und je offener Aufgabe ein Teil (`agent: ""`, `auftrag: "T02 Titel"`). Mit `needsError` wird jede Übergabe mit diesem Text abgelehnt.
- **Arbeitsordner:** einer je Person und Plan (`workspaces/<person>/<id>`), angelegt mit `from` = Sammelzweig. Ein neues Teil beginnt mit `startFrom`, ein angehaltenes setzt ohne fort. `einrichten` läuft beim Anlegen und wenn sich seitdem eine Lockdatei im Hauptordner geändert hat (`bun.lock`, `package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`, `uv.lock`, `Cargo.lock`).
- **Zusammenführen:** Auf `bereit` wartet der Hauptprozess auf die Sperre dieses Plans und ruft `go()`. Auf `eingeholt` mit `ok` folgt `advance`, dann wird die Sperre frei. Sie wird in jedem Fall frei, wenn der Prozess endet.
- **Einholen gescheitert:** Beim ersten Mal alte Lösung als `runde-<n>.diff` sichern, `runde + 1`, `neustarts: 1`, Meldung als `hinweis`, Status `wartet`, gleiche Person. Beim zweiten Mal `gescheitert`.
- **Gescheitert nach Korrekturen:** Offenes mit `setAside` als `runde-<n>.diff` sichern, der Ordner ist damit frei für das nächste Teil.
- **Nach jeder Änderung an einem Teil** bekommt der Sammelauftrag `sharedState`.
- **Anhalten, Fortsetzen, Verwerfen, Zurückgeben** am Sammelauftrag gelten für alle Teile. Zurückgeben setzt nur gescheiterte Teile auf `wartet`. Nach `zur_abnahme` entsteht ein Teil `A1` mit dem Text aus `orderPlan`. Direkt an einem Teil lehnen diese Aktionen ab: „Das gehört zu einem gemeinsamen Plan.“
- **Abnehmen:** `acceptWorkspace` für den Sammelzweig, danach fallen Teile und Personenordner weg.
- **Entlassen:** Ein Teil verliert Person und Arbeitsordner und wartet neu. Ein geteilter Plan hindert niemanden am Entlassen, solange die Person nicht gerade arbeitet.

- [ ] **Schritt 1:** `test/firma/office.ts`: Der falsche Arbeitsprozess bekommt `go()` und merkt sich `gone: boolean`.
- [ ] **Schritt 2: Tests in `test/firma/geteilt.test.ts`.** Plan: T01; T02 und T03 mit `Braucht: T01`; T04 mit `Braucht: T02, T03`. Raum mit zwei Entwicklern, `slots: 2`.
  - erst läuft nur T01, danach T02 und T03 zugleich in verschiedenen Ordnern, danach T04
  - beide melden `bereit`: nur einer bekommt `go`, der zweite nach `eingeholt` des ersten
  - am Ende `zur_abnahme`, `stand` 4 von 4, `accept` bringt alle vier Dateien ins Projekt und entfernt Ordner und Zweige `firma/*`
  - an eine Person gegeben entsteht kein Sammelauftrag
  - T02 scheitert: T03 läuft fertig, T04 startet nicht, Sammelauftrag `gescheitert` und nennt T02; `sendBack` startet nur T02, und `order.umsetzer` enthält den alten Versuch
  - Einholen mit `konflikt`: ein Neustart bei derselben Person, beim zweiten Mal `gescheitert`
  - die Person mit dem gescheiterten T02 übernimmt T03 in einem sauberen Ordner
  - `stop` hält beide an, `resume` setzt beide im selben Ordner fort
  - neues `Firma` auf demselben Ordner nach `bereit` ohne `go`: `angehalten`, Sammelzweig unverändert
  - T01 steht schon im Projekt: kein Teil dafür, T02 und T03 starten sofort
  - `fire` einer nicht arbeitenden Person: Ihr Teil übernimmt die andere
  - `discard` entfernt alle Ordner und Zweige des Plans
- [ ] **Schritt 3:** Tests laufen lassen, erwartet: FAIL.
- [ ] **Schritt 4: Umsetzen.** Wächst `firma.ts` dabei über 650 Zeilen, kommt der geteilte Ablauf in eine eigene Klasse `SharedPlans` in `src/core/firma/shared-plans.ts`.
- [ ] **Schritt 5:** Prüfung grün, dann committen.

```bash
git add proletariallm/src/core/firma proletariallm/test/firma
git commit -m "feat(firma): ein Raum teilt sich einen Plan"
```

---

# T06 – Prüfungen nur einzeln

**Interfaces**
- Produces in `src/core/firma/lock.ts`: `withLock<T>(file: string, action: () => Promise<T>, signal?: AbortSignal): Promise<T>`
- Produces: `ProjectSetup.einzeln?: boolean`, `WorkOrder.sperre?: string`

- [ ] **Schritt 1: Tests in `test/firma/lock.test.ts`.** Zwei Aktionen überschneiden sich nie. Nach einem Fehler ist die Sperre frei. Eine Sperre, deren Prozess nicht mehr lebt, wird übernommen. Ein Abbruch beendet das Warten.
- [ ] **Schritt 2: Test in `test/firma/projects.test.ts`:** `einzeln` wird gespeichert, fehlt es in der Datei, gilt `false`.
- [ ] **Schritt 3:** Tests laufen lassen, erwartet: FAIL.
- [ ] **Schritt 4: Umsetzen.** Die Datei entsteht mit `open(file, "wx")` und enthält die Prozessnummer, Wartezeit 300 ms. Ist `sperre` gesetzt, läuft jeder Prüfbefehl darunter, auch beim Einholen. In `Setup` (`ui/Firma.tsx`) ein Kästchen „Prüfungen nur einzeln, zum Beispiel bei festen Ports“.
- [ ] **Schritt 5:** Prüfung grün, dann committen.

```bash
git add proletariallm/src proletariallm/test
git commit -m "feat(firma): Prüfungen eines Projekts auf Wunsch nacheinander"
```

---

# T07 – Wer woran sitzt

**Interfaces**
- Consumes: `Job.geteilt`, `Job.teil` aus T03
- Produces in `src/client/web/ui/FirmaShared.tsx`: `SharedTasks({ parts, names, onOpen }: { parts: Job[]; names: Record<string, string>; onOpen: (id: string) => void })`, `waitingFor(part: Job, parts: Job[]): string[]`

- [ ] **Schritt 1: Tests in `test/ui/firma-shared.test.tsx`.**
  - Die Firmenliste zeigt den Sammelauftrag einmal und keine Teile. Statt einer Person steht dort der Raum.
  - Die Aufgabenliste zeigt „✔ T01 … Jonna“, „● T02 … Jonna · prüft“, „○ T04 … wartet auf T03“. Fertige Voraussetzungen werden nicht genannt.
  - Kopfzeile: „2 von 4 fertig · 2 arbeiten“.
  - Ein Klick auf ein laufendes Teil ruft `onOpen` mit dessen Kennung. Teile haben keine Knöpfe zum Abnehmen oder Verwerfen.
  - Zeichen haben einen lesbaren Namen für Vorleseprogramme (`fertig`, `arbeitet`, `wartet`, `gescheitert`).
- [ ] **Schritt 2:** Test laufen lassen, erwartet: FAIL.
- [ ] **Schritt 3: Umsetzen.** `Order` zeigt bei `geteilt` die Aufgabenliste über dem Diff. `Person` zeigt bei einem Teil dessen Titel.
- [ ] **Schritt 4:** Im Browser mit einem Testbüro ansehen, hell und dunkel, schmal und breit.
- [ ] **Schritt 5:** Prüfung grün, dann committen.

```bash
git add proletariallm/src/client proletariallm/test/ui
git commit -m "feat(firma): Aufgaben eines geteilten Plans anzeigen"
```

---

# T08 – Doku und Nachweis

- [ ] **Schritt 1:** `proletariallm/README.md`, Abschnitt Firma: `Braucht:` mit Beispiel, Übergabe an den Raum, „Prüfungen nur einzeln“.
- [ ] **Schritt 2:** `docs/assistant/adr/ADR-014-plan-geteilt-im-raum.md`, löst ADR-012 in Punkt 1 ab. ADR-012 bekommt den Verweis. ADR-013 ist die Modellwahl.
- [ ] **Schritt 3: Nachweis mit Qwen4** (GPU vorher mit Tobi absprechen): ein Plan mit vier unabhängigen Aufgaben, einmal an eine Person, einmal an den Raum mit zwei. Ziel: mindestens 25 % weniger Gesamtzeit, grüner Sammelzweig. Das Ergebnis kommt in ADR-014, auch wenn das Ziel verfehlt wird.
- [ ] **Schritt 4:** Ganze Testsuite und Typprüfung grün, dann committen.

```bash
git add proletariallm/README.md docs/assistant/adr
git commit -m "docs(firma): geteilte Pläne erklären und belegen"
```
