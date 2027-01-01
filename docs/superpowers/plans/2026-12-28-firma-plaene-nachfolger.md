# Firma, Teil 3: Pläne für Räume, lernende Nachfolger

**Spec:** `docs/superpowers/specs/2026-12-28-firma-design.md`, Abschnitte „Ablauf eines Auftrags“ und „Einstellen und feuern“ · **Entscheidungen:** ADR-010, ADR-011, ADR-012 (entsteht in T02)

**Ziel:** Tobi gibt einem Raum einen fertigen Plan, der dort Aufgabe für Aufgabe durchläuft. Und er ersetzt jemanden durch einen Nachfolger, dessen Stellenbeschreibung aus den Einwänden der alten Akte lernt.

**Aufbau:** Ein Plan ist **ein** Auftrag: eine Person, ein Workspace, ein Prozess, eine Abnahme. Der vorhandene Plan-Runner arbeitet darin alle Aufgaben ab und committet jede einzeln. Der Nachfolger nutzt den vorhandenen Weg „Bewerbung ansehen, dann einstellen“. Damit ist Stufe 1 der Spec vollständig.

**Technik:** TypeScript, Bun, React 19, vorhandene Hilfen, keine neuen Abhängigkeiten.

## Reihenfolge

T01 bis T06 nacheinander, umgesetzt von Sonnet im Worktree `proletaria-llm-firma` auf `feat/firma`. T01, T02 und T03 ändern dieselbe Datei `firma.ts` und laufen deshalb nie gleichzeitig. T05 und T06 ändern beide `Firma.tsx`.

## Regeln für jede Aufgabe

- Zuerst die genannten Tests schreiben und rot sehen, dann umsetzen. Der Plan nennt Schnittstellen, feste Texte und erwartetes Verhalten; den Code schreibst du selbst, kurz und im Stil der Nachbarn.
- Unter „Dateien“ stehen Pfade relativ zu `proletariallm/src/`, Tests und `docs/` relativ zu `proletariallm/` und zum Repo. Vollständig stehen sie im Commit-Block. Nur die Dateien der eigenen Aufgabe ändern.
- Tests nutzen `tempDir()`, `office()` aus `test/firma/office.ts` und die Modell-Attrappe `test/firma/model.ts`. Nichts in `~/.proletaria`, kein echter Modellaufruf, keine GPU, kein Push.
- Fertig heißt: Typprüfung und alle Tests unter `test/firma/` grün, bei T04 bis T06 auch `test/ui/`. Danach ein lokaler Commit.
- Kommentare und Texte für den Nutzer auf Deutsch, mit „du“. Texte in „“ wörtlich übernehmen.

## Prüfung

```bash
bun run --cwd proletariallm check
bun --cwd=proletariallm test test/firma/
```

## Worauf der Prüfer achtet

- Der Plan wird zwischen Ansehen und Übergeben geändert: abgelehnt, nichts startet (T01).
- Die Plandatei wird während des Laufs geändert oder gelöscht: Der Lauf merkt davon nichts, er nutzt seine Kopie (T01).
- Anhalten mitten in T03 und Fortsetzen, auch nach einem Neustart: T01 und T02 laufen nicht noch einmal (T02).
- Die Abnahme eines langen Plans stößt auf einen Konflikt: Kein Commit geht verloren (T02).
- Beim Ersetzen schlägt ein Schritt fehl: Niemand ist entlassen, bevor der Nachfolger da ist und die offene Arbeit hat (T03).

---

# T01 – Plan an einen Raum geben

**Dateien:** `core/plan/overview.ts`, `core/firma/queue.ts`, `core/firma/firma.ts`, neu `test/firma/plaene.test.ts`

**Schnittstellen**

```text
overview.ts   export const planDigest = (markdown: string): string        // sha256 hex, inspectPlan nutzt sie auch
queue.ts      export interface PlanRef { datei: string; titel: string; /** angesehene Fassung */ digest: string; /** alle Aufgaben bestanden */ fertig?: boolean }
              export interface PlanStand { erledigt: number; gesamt: number; aufgabe?: string }
              NewJob     + id?: string; plan?: PlanRef; stand?: PlanStand
              JobDetails + plan?: PlanRef; stand?: PlanStand
firma.ts      plans(projekt: string): Promise<PlanSummary[]>
              planOverview(projekt: string, datei: string): Promise<PlanOverview>
              assignPlan(an: string, datei: string, digest: string): Promise<Job>
```

**Verhalten**

- `plans` und `planOverview` nutzen `listPlans` und `inspectPlan` mit dem Projektordner. Gehört der Ordner zu keinem Raum: „Dieses Projekt gehört zu keinem Raum.“
- `assignPlan` wählt die Person wie `assign` und fragt genauso nach Vertrauen. Den gemeinsamen Teil herausziehen, nicht kopieren.
- Den Inhalt einmal lesen, `planDigest` damit vergleichen und genau diesen Inhalt nach `auftraege/<id>/plan.md` schreiben (`this.folder(id)`). Erst danach `queue.add` mit dieser `id`. Sonst könnte ein `kick()` dazwischen einen Auftrag ohne Datei starten.
- `auftrag` ist `Plan: <Titel>`, `stand` zählt alle Aufgaben, `erledigt` die schon committeten.
- Ablehnen mit: „Der Plan hat sich geändert, seit du ihn angesehen hast. Sieh ihn dir noch einmal an.“ · „In diesem Plan ist nichts mehr offen.“ · „Dieser Plan liegt schon bei <Name>.“ (dasselbe Projekt über `folderKey`, dieselbe Datei, Auftrag noch nicht `fertig`).
- `PlanOverview.blocker` verhindert nichts: Der Workspace entsteht frisch aus dem letzten Commit.

**Tests**

1. Raum bekommt einen Plan mit zwei Aufgaben: Auftrag `wartet` mit `stand {erledigt: 0, gesamt: 2}`, die Kopie gleicht dem Original Byte für Byte.
2. Eine Aufgabe ist im Projekt schon committet: `erledigt` ist 1. Sind es alle: abgelehnt.
3. Falscher Digest: abgelehnt, die Warteschlange bleibt leer.
4. Derselbe Plan ein zweites Mal: abgelehnt mit Namen. Nach Verwerfen geht es wieder.
5. `../fremd.md` und ein Ordner ohne Raum: abgelehnt.
6. Tester im Raum: Der Plan geht an den Entwickler.

**Stand nach dem ersten Versuch: Das meiste in den Dateien stimmt. Genau das hier ist noch zu ändern:**

1. `firma.ts`: In `work()` und `prepare()` gehört in dieser Aufgabe nichts geändert, das ist T02. Setze beide auf den alten Stand zurück: beim Ereignis `start` nur `{ eingerichtet: true }`, keine Zeile für `done`, beim Abschluss nur `status` und `bericht`, in `prepare()` immer `runde-<n>.md` mit `orderPlan`. Damit verschwinden auch die beiden Typfehler.
2. `firma.ts`, `assignPlan`: Vor `writeFile` fehlt `await mkdir(this.folder(id), { recursive: true })`.
3. `overview.ts`: Kein Feld `markdown` in `PlanOverview`, sonst geht der ganze Text an den Browser. Die Funktion heißt weiter nur `inspectPlan`, ohne zweiten Namen. `firma.ts` ruft `inspectPlan` auf und liest den Text danach selbst mit `readFile`.
4. Testplan `PLAN`: Jede Aufgabe braucht am Ende einen bash-Block mit `git add a.txt` und `git commit -m "feat: Eins"` (die zweite: `b.txt`, `"feat: Zwei"`). Ohne diese Zeilen erkennt `inspectPlan` die Datei nicht als Plan und meldet „Plan nicht gefunden“. Der text-Block mit „erledigt“ fällt weg.
5. In jedem Test direkt nach `office()`: `state.free = false`. Sonst startet der Auftrag sofort, und `discard` lehnt ihn als laufend ab.
6. Test „schon committet“: Nimm `PLAN` mit zwei Aufgaben. Nach dem Commit „feat: Eins“ ist der Stand `{ erledigt: 1, gesamt: 2 }`. Verwirf den Auftrag, committe „feat: Zwei“, dann wird abgelehnt.
7. Test „fremde Ordner“: `plans(folders[0])` liefert den Plan `plan.md`, nicht eine leere Liste. Für den Ordner ohne Raum nimm `folders[1]`, ohne neuen Vorschlag. Die Raumart „pause“ gibt es nicht.

```bash
git add proletariallm/src/core/plan/overview.ts proletariallm/src/core/firma/queue.ts proletariallm/src/core/firma/firma.ts proletariallm/test/firma/plaene.test.ts
git commit -m "feat(firma): Räume nehmen fertige Pläne an"
```

---

# T02 – Plan ausführen, fortsetzen, zurückgeben, abnehmen

> Umgesetzt wird diese Aufgabe in kleinen Schritten: `2026-12-28-firma-t02-schritte.md` (U01 bis U06).

**Dateien:** `core/firma/firma.ts`, `core/firma/order.ts`, `core/firma/workspace.ts`, `test/firma/plaene.test.ts`, `test/firma/order.test.ts`, `test/firma/workspace.test.ts`, neu `docs/assistant/adr/ADR-012-plan-als-ein-auftrag.md`

**Schnittstellen**

```text
order.ts      export function roomPlan(markdown: string, pruefen: string[]): string
workspace.ts  export async function setAside(ws: Workspace, file: string): Promise<string>
firma.ts      sendBack(id: string, text: string, digest?: string): Promise<void>
```

„Planlauf“ heißt unten: `job.plan && !job.plan.fertig`.

**Verhalten**

- **Start:** Ein Planlauf schreibt `roomPlan(Kopie, setup.pruefen)` nach `runde-<n>.md`, sonst bleibt alles wie heute. `roomPlan` stellt bei vorhandenen Prüfbefehlen `## Prüfung` mit einem bash-Block vor den Text, entfernt vorher ein BOM und lässt den Rest unverändert. So gelten Projekt- und Planprüfungen.
- **Fortsetzen:** Dieselbe Runde heißt derselbe Dateiname. Der Runner erkennt daran die unterbrochene Aufgabe. Dafür ist nichts Neues nötig, nur ein Test.
- **Fortschritt,** nur im Planlauf: Beim Planereignis `start` wird `stand.erledigt = gesamt - tasks.length`, bei `phase` wird `aufgabe` gesetzt, bei `done` zählt `erledigt` hoch. Jede Änderung meldet `changed()`. Endet der Planlauf mit `done`, wird `plan.fertig = true`, `erledigt = gesamt` und `aufgabe` fällt weg.
- **Akte:** weiterhin ein Eintrag je Lauf. `nachbesserungen` ist die Summe der höchsten Versuche je Aufgabe, nicht mehr das Maximum über alles. Für freie Aufträge ändert sich dadurch nichts.
- **Zurückgeben im Planlauf** (gescheitert oder angehalten): `setAside` sichert nur das nicht Committete als `runde-<n>.diff`, gibt es als Text zurück und leert den Workspace mit `resetWorkspace`. Dabei neue Dateien und Binärdateien mitnehmen (`add -A`, dann `diff --cached --binary`). Die offene Aufgabe beginnt also sauber, und der Prüfer sieht wieder die ganze Änderung.
- **Hinweis im Planlauf:** Rückmeldung und Fehlergrund wie heute, dahinter der gesicherte Diff, zusammen höchstens `MAX_HINT`. Der Umsetzer bekommt ihn vor der Aufgabe mit der Zeile „Rückmeldung zu <Aufgabe>, gilt nur für sie:“. Der Prüfer bekommt nur Tobis Text ohne Diff. Dafür `hinweis` (Text und Grund) und den Diff getrennt halten; der Diff wird beim Start aus der Datei der Vorrunde gelesen.
- **Korrigierter Plan:** Mit `digest` liest `sendBack` die Plandatei im Projekt neu, prüft wie in T01 und ersetzt die Kopie, `gesamt`, `titel` und `digest`. Schon committete Aufgaben überspringt der Runner. Fehlt die Datei oder passt der Digest nicht, bleibt alles beim Alten.
- **Zurückgeben nach bestandenem Plan:** Es läuft ein freier Auftrag wie heute über `orderPlan`, mit `auftrag` = „Nachbessern am fertigen Plan „<Titel>“. Alle Aufgaben sind umgesetzt, ändere nur, was die Rückmeldung verlangt.“ Konflikte, Zwischenstände und Runden verhalten sich dann wie bei jedem Auftrag, außer im nächsten Punkt.
- **Konflikt bei der Abnahme** eines Auftrags mit `plan`: Nichts verwerfen, Status bleibt `zur_abnahme`. Fehler: „Das Projekt hat sich inzwischen geändert, und die Arbeit passt nicht mehr dazu. Sie bleibt im Branch <branch>. Führe ihn selbst zusammen und nimm danach ab, oder verwirf den Auftrag.“ Freie Aufträge starten wie bisher neu.
- **ADR-012** (höchstens 25 Zeilen, Aufbau wie ADR-011, Status „vorgeschlagen“): ein Plan ist ein Auftrag. Gründe: Aufgaben bauen aufeinander auf, ein Branch, eine Abnahme, Fortsetzen gibt es schon. Verworfen: ein Auftrag je Aufgabe. Folge: Ein langer Plan belegt den einen Platz, bis er fertig ist oder angehalten wird.

**Tests**

1. Zwei Aufgaben über echte Repos und `office()`: Ereignisse `start`, `phase`, `done` ergeben `1 von 2`, danach `zur_abnahme` mit `fertig: true`; die Abnahme bringt beide Commits ins Projekt.
2. Ganzer Weg über `runWorkOrder` mit der Modell-Attrappe und einem Plan aus zwei Aufgaben: zwei Commits mit den Betreffs aus dem Plan.
3. Anhalten in Aufgabe 2, `Firma` neu laden, fortsetzen: gleiche Plandatei, gleicher Workspace, der erste Commit ist noch da.
4. Scheitern in Aufgabe 2 mit geänderter, neuer und binärer Datei, dann zurückgeben: Workspace sauber, `runde-1.diff` lässt sich mit `git apply` anwenden, der erste Commit bleibt. Hinweis steht beim Umsetzer, beim Prüfer ohne Diff.
5. Zurückgeben mit neuem Digest: Kopie und `gesamt` neu. Mit falschem Digest: Fehler, Kopie und Status unverändert.
6. Bestandener Plan, zurückgegeben mit Text: Die nächste Runde ist ein Plan mit genau einer Aufgabe `A1`.
7. Konflikt: Status `zur_abnahme`, Branch und Commits vorhanden, das Projekt unverändert. Nach einem Merge von Hand gelingt die Abnahme.
8. `roomPlan`: Prüfbefehle erscheinen in `parsePlan(...).checks`, Aufgaben bleiben gleich, auch mit BOM und CRLF. Ohne Befehle kommt der Text unverändert zurück.
9. Versuche 2 in Aufgabe 1 und 1 in Aufgabe 2 ergeben 3 Nachbesserungen.

```bash
git add proletariallm/src/core/firma/firma.ts proletariallm/src/core/firma/order.ts proletariallm/src/core/firma/workspace.ts proletariallm/test/firma/plaene.test.ts proletariallm/test/firma/order.test.ts proletariallm/test/firma/workspace.test.ts docs/assistant/adr/ADR-012-plan-als-ein-auftrag.md
git commit -m "feat(firma): Pläne laufen im Raum Aufgabe für Aufgabe"
```

---

# T03 – Nachfolger aus der Akte

**Dateien:** `core/firma/ask.ts`, `core/firma/firma.ts`, `test/firma/ask.test.ts`, neu `test/firma/nachfolger.test.ts`

**Schnittstellen**

```text
ask.ts    export interface Successor { name: string; beschreibung: string; gelernt: string[] }
          export async function proposeSuccessor(ask: Ask, options: { alt: Agent; einwaende: string[]; namen: string[] }): Promise<Successor>
firma.ts  export interface Candidate extends NewAgent { ersetzt?: { id: string; name: string; beschreibung: string }; gelernt?: string[] }
          FirmaView.bewerbung: Candidate | null
          replace(id: string): Promise<void>
          hire(person: NewAgent, ersetzt?: { id: string; notizbuch: boolean }): Promise<void>
```

**System-Text `SUCCESSOR_SYSTEM`, wörtlich:**

```text
Du verbesserst die Stellenbeschreibung eines Software-Agenten für seinen Nachfolger. Antworte nur mit einem JSON-Objekt, ohne Erklärung.

{"name": "<Vorname>", "beschreibung": "<Beschreibung>", "gelernt": ["<Lehre>"]}

Das zeigt nur die Form. Ersetze jeden Platzhalter in <> durch einen echten Wert und übernimm nie einen.

- name: ein Vorname, den es in der Firma noch nicht gibt.
- beschreibung: die bisherige Beschreibung in der Du-Form, ergänzt um Regeln, die solche Einwände künftig verhindern. Höchstens acht Sätze. Behalte, was sich bewährt hat.
- gelernt: ein bis vier kurze Sätze, je einer pro Regel: welcher Einwand kam vor, was gilt jetzt.
- Schreib allgemeine Regeln, nichts über einen einzelnen Auftrag, keine Dateinamen und keine Kennungen.
- Erfinde keine Fehler. Nimm nur, was in den Einwänden steht.
```

**Verhalten**

- `replace` läuft über `think`, ändert nichts am Team und füllt nur `candidate`. Rolle und Raum kommen vom Vorgänger, nicht vom Modell.
- Mitgegeben werden bisherige Beschreibung, vergebene Namen und die letzten 10 Einwände aus der Akte, je höchstens 400 Zeichen. Ohne Einwände, noch vor dem Modellaufruf: „In der Akte von <Name> steht kein Einwand. Es gibt nichts, woraus ein Nachfolger lernen könnte.“
- Prüfung der Antwort über `once`: Name fehlt oder vergeben, `<` oder `>` in Name oder Lehren, Beschreibung leer, über 1200 Zeichen oder gleich der alten, `gelernt` nicht ein bis vier nichtleere Texte.
- `hire` mit `ersetzt`, alles in **einem** `changeStaff`, in dieser Reihenfolge: prüfen (Vorgänger da, gleicher Raum, kein laufender Auftrag und `picking` ist 0), einstellen, auf Wunsch Notizbuch kopieren, offene Aufträge mit `reassign` übergeben, Vorgänger entlassen. Scheitert ein Schritt, arbeitet der Vorgänger noch hier. Die Akte wird nicht vererbt.
- Wartende Arbeit darf währenddessen nicht starten: `kick()` startet nichts, solange `staffing` gilt, und `changeStaff` ruft am Ende `kick()`.

**Tests**

1. `replace` ohne Einwände: Fehler, das Modell wurde nicht gefragt.
2. Mit Einwänden: `bewerbung` nennt Vorgänger, alte Beschreibung und Lehren; Team unverändert. Der Prompt enthält den letzten Einwand, nicht den elftletzten.
3. Antwort mit Platzhalter oder dem Namen des Vorgängers: genau eine Nachfrage. Zweimal falsch: Fehler, keine Bewerbung.
4. Einstellen mit `ersetzt`: Der wartende und der abzunehmende Auftrag gehören dem Nachfolger, der Vorgänger liegt in `archiv/`, das Notizbuch ist kopiert. Mit `notizbuch: false` ist es leer.
5. Vorgänger arbeitet gerade: Fehler, danach gibt es keine neue Person.
6. Scheitert das Übergeben, ist der Vorgänger noch da und nicht archiviert.
7. Doppelklick auf Einstellen: eine neue Person.

```bash
git add proletariallm/src/core/firma/ask.ts proletariallm/src/core/firma/firma.ts proletariallm/test/firma/ask.test.ts proletariallm/test/firma/nachfolger.test.ts
git commit -m "feat(firma): Nachfolger lernen aus der Akte"
```

---

# T04 – Anschluss an Server und Fenster

**Dateien:** `client/web/firma-state.ts`, `client/web/firma.ts`, `client/web/server.ts`, `test/ui/firma-desk.test.ts`, `test/ui/server.test.ts`

**Schnittstellen**

```text
FirmaMessage + { type: "firma_plan"; an: string; datei: string; digest: string }
             + { type: "firma_replace"; id: string }
             firma_hire + ersetzt?: { id: string; notizbuch: boolean }
             firma_back + digest?: string
FirmaDesk    + plans(projekt): Promise<PlanSummary[]>; planOverview(projekt, datei): Promise<PlanOverview>
GET /api/firma/plans?projekt=…            -> PlanSummary[]
GET /api/firma/plan?projekt=…&datei=…     -> PlanOverview
```

- Beide Adressen verhalten sich wie `/api/firma/diff`: nur angemeldet, Fehler als Text mit 404. `server.ts` erweitert dafür das `Pick` von `backend.firma`.

**Tests**

1. Jede neue Nachricht erreicht mit allen Feldern die passende Methode, ein Fehler kommt als `firma_refused` samt Anfrage zurück.
2. Beide Adressen liefern Daten; ohne Cookie 401, bei fremdem Ordner 404 mit Text, ohne Firma 404.

```bash
git add proletariallm/src/client/web/firma-state.ts proletariallm/src/client/web/firma.ts proletariallm/src/client/web/server.ts proletariallm/test/ui/firma-desk.test.ts proletariallm/test/ui/server.test.ts
git commit -m "feat(firma): Pläne und Nachfolger über den Server"
```

---

# T05 – Pläne in der Oberfläche

**Dateien:** neu `client/web/ui/FirmaPlan.tsx`, `client/web/ui/Firma.tsx`, `client/web/ui/styles.css` (nur falls nötig), `test/ui/firma.test.tsx`

**Schnittstelle**

```text
export function RoomPlans(props: { projekt: string; an: string; disabled: boolean; send: Send }): JSX.Element
export const progressLabel = (job: Job): string     // „3 von 9 · T04“, ohne laufende Aufgabe „3 von 9“, ohne Plan „“
```

**Verhalten**

- In der Raumkarte unter „Auftrag geben“ ein zugeklapptes `details` „Fertigen Plan geben“. Erst beim Aufklappen laden, bei jedem Aufklappen neu. „Auftrag an“ gilt auch hier.
- Die Liste nutzt `PlanList`. Nach der Auswahl zeigt die Karte Titel, Aufgaben mit Haken für Erledigtes, die Prüfbefehle des Plans mit dem Satz „Diese Befehle laufen ohne weitere Rückfrage auf deinem Rechner.“ und den Knopf „Plan geben“. Er schickt den Digest der gezeigten Fassung.
- Ist `blocker` gesetzt: „Im Projekt liegt etwas, das noch nicht committet ist. Der Raum arbeitet mit dem letzten Commit.“ Der Knopf bleibt frei. Sind alle Aufgaben erledigt, ist er gesperrt.
- Auftragsliste und Auftragsansicht zeigen `progressLabel` neben dem Status.
- Beim Zurückgeben eines Planlaufs lädt die Ansicht die Übersicht. Weicht ihr Digest von dem ab, der bei der Übergabe galt, erscheint das Kästchen „Der Plan im Projekt ist neuer. Neue Fassung verwenden“, angehakt, darunter deren Aufgaben und Prüfbefehle. Nur angehakt geht `digest` mit. Verglichen wird mit `job.plan.digest`.
- Ladefehler stehen als `role="alert"` in der Karte. Antworten einer alten Auswahl überschreiben die neue nicht. Alles per Tastatur bedienbar, brauchbar ab 375 px Breite.

**Tests** (Rendern wie in den Nachbartests): `progressLabel` in allen drei Fällen; Raumkarte mit und ohne Leute; Aufgaben, Haken und Prüfbefehle; Hinweis bei `blocker`; gesperrter Knopf bei lauter Erledigtem; Kästchen nur bei abweichendem Digest und nur im Planlauf.

```bash
git add proletariallm/src/client/web/ui proletariallm/test/ui/firma.test.tsx
git commit -m "feat(firma): Pläne in der Oberfläche vergeben und verfolgen"
```

---

# T06 – Nachfolger in der Oberfläche

**Dateien:** `client/web/ui/Firma.tsx`, `client/web/ui/styles.css` (nur falls nötig), `test/ui/firma.test.tsx`

**Verhalten**

- In der Personenkarte neben „Entlassen“ der Knopf „Nachfolger vorschlagen“. Nur sichtbar, wenn die Akte Einwände hat; gesperrt, solange ein Auftrag läuft oder das Modell denkt.
- Hat `bewerbung` ein `ersetzt`, zeigt `Candidate` die Überschrift „Nachfolger für <Name>“, die Liste „Gelernt aus der Akte“, die alte Beschreibung zum Aufklappen und die neue zum Bearbeiten. Raum und Rolle stehen fest als Text da.
- Kästchen „Notizbuch übernehmen“, angehakt. Darunter: „<Name> wird entlassen, offene Arbeit geht an den Nachfolger.“ Der Knopf heißt „Ersetzen“ und fragt mit `Confirm` nach.
- Ohne `ersetzt` bleibt die Bewerbung, wie sie ist.

**Tests:** Knopf nur mit Einwänden; Nachfolgerkarte mit Lehren, alter und neuer Beschreibung; gewöhnliche Bewerbung unverändert; die gesendete Nachricht enthält `ersetzt.id` und `notizbuch`.

```bash
git add proletariallm/src/client/web/ui proletariallm/test/ui/firma.test.tsx
git commit -m "feat(firma): Nachfolger in der Oberfläche"
```

---

## Abnahme (macht Claude, nicht der Umsetzer)

1. Volle Testreihe, Typprüfung, Exe-Bau.
2. Im Browser mit Attrappe: Plan geben, anhalten, fortsetzen, zurückgeben mit neuer Fassung, abnehmen; Nachfolger vorschlagen und ersetzen.
3. Nach Tobis Ja auf der GPU: ein Plan mit drei Aufgaben in einem Wegwerf-Projekt, einmal mittendrin angehalten. Dazu drei Nachfolger-Vorschläge aus echten Einwänden: alle gültig, keine erfundenen Fehler.

## Nicht dabei

- Einen Plan auf mehrere Leute verteilen oder nur zum Teil abnehmen
- Konflikte vom Modell lösen lassen
- Automatisch ersetzen oder entlassen
- Übersicht als Mindmap, zwei Plätze, 3D-Büro: Das sind die Stufen 2 bis 4 der Spec.
