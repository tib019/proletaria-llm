# Design-Canvas (Stufe 3) – Bauplan

> **Für die Umsetzung:** Aufgabe für Aufgabe mit superpowers:executing-plans (oder superpowers:subagent-driven-development).

**Ziel:** Entwürfe selbst anfassen, ohne Modell und sofort: Text tippen, Farben, Größe und Abstände ändern, verschieben, duplizieren, löschen, rückgängig. Dazu eine neue Art „Canvas“ mit fester Fläche und frei gesetzten Elementen.

**Aufbau:** Der Rahmen meldet nur, *was* geschehen soll (`CanvasOp` mit Kennung). Der Server ändert damit den Quelltext der Datei und schickt eine neue Revision; der Rahmen lädt neu. Es wird nie die laufende Seite zurückgeschrieben. Rückgängig merkt sich der Server als ganze Stände.

**Technik:** TypeScript, Bun 1.5 (`HTMLRewriter`), React 19. Keine neuen Pakete.

**Entwurf:** `docs/superpowers/specs/2026-12-26-bilder-und-design-design.md`, Teil 2, Abschnitte „Canvas“, „Gezielt ändern lassen“, „Sicherheit“. Bei Widerspruch gilt der Entwurf.

**Nicht in dieser Stufe:** Logo, Varianten, eigener Stil, Selbstkontrolle, PDF/SVG/ICO, „An Agent übergeben“ (Stufe 4). Eigene Bilder einfügen (siehe „Entscheidungen“).

## Gemessen am 27.12.2026 (Chrome, Bun 1.5)
- Bereich und Elternteil jedes Elements lassen sich mit Marken um alle `[data-d]` bestimmen. Marken wieder entfernt: Quelltext **bytegleich**. 3000 Elemente: 4 ms.
- `onEndTag` wirft bei `<br>` und `<img>`; das ist abzufangen. Fehlt ein schließendes Tag (`<li>a<li>b`), gibt es keine Endmarke und das Elternteil der folgenden Geschwister stimmt nicht.
- Ein zweiter Rahmen im Hintergrund ist nach **5 bis 9 ms** bereit (600 Absätze). Neuladen nach jedem Handgriff ist also machbar, wenn erst nach „ready“ gewechselt wird.
- Tippen in einem `contenteditable="plaintext-only"` um einen Textknoten geht im abgeschotteten Rahmen, auch in `<button>`.
- Griffe in einem geschlossenen Schatten am `<html>` funktionieren mit CSP und Nonce. **Aber:** Ein Entwurf mit `div{display:none!important}` versteckt sie, wenn der Stil des Wirts nicht selbst `!important` ist.
- **Offen:** Im Versuch kamen Zeigerereignisse außerhalb des Rahmens trotz `setPointerCapture` nicht an. Ob das nur am DevTools-Protokoll liegt, zeigt die Prüfung im echten Fenster (T03).

## Entscheidungen
- **Handgriffe stehen als `style` am Element.** Das trifft genau dieses Element, auch wenn sich mehrere eine Klasse teilen. Preis: Der Wert gilt in allen Breiten und schlägt `:hover`. Der Hinweis „gilt für alle Breiten“ steht im Eigenschaftenfeld.
- **Text je Textstück:** `<p>Komm <b>vorbei</b></p>` hat zwei Stücke. Formatierung im Text bleibt so erhalten.
- **Fehlt ein schließendes Tag**, werden Text, Verschieben, Duplizieren und Löschen mit Grund abgelehnt, statt zu raten. Farben und Größen gehen trotzdem.
- **Keine eigenen Bilder in dieser Stufe:** Ein Foto als `data:` läge im Quelltext, den das Modell bei `design_read` ganz liest. Das sprengt das Kontextfenster und braucht erst eine Ablage neben dem Entwurf.
- **Rückgängig reicht bis zum letzten Auftrag** an das Modell oder bis zum Öffnen. Weiter zurück führen die Fassungen.

## Regeln für jede Aufgabe
- Pfade ab Repo-Ordner; `src/…` und `test/…` meinen `proletariallm/…`. Importe in `src` mit `@/`, in `ui/` relativ.
- Test zuerst, scheitern sehen, dann Code. Kein `any`, kein `dangerouslySetInnerHTML`.
- `src/client/web/ui` und `state.ts` laufen im Browser: aus `core` und `shared` nur Typen importieren.
- Texte deutsch, kurz, echte Umlaute.
- Arbeitsordner `proletaria-llm-design`, Zweig `feat/design-canvas`. Kein Merge und kein Push ohne Ansage des Nutzers.
- **GPU:** Kein Schritt vor der Abnahme braucht das Modell. Vor dem einen Modell-Lauf in T06 den Nutzer fragen, andere Sitzungen nutzen die Karte.

## Prüfbefehle
Aus `proletariallm/`; die Testteile laufen nebeneinander.
```bash
bunx tsc --noEmit
bun test test/design-ops.test.ts test/design.test.ts test/design-agent.test.ts
bun test test/design-canvas.test.ts test/design-preview.test.ts
bun test test/ui
```

## Worauf die Abnahme besonders schaut
1. Eine gefälschte Nachricht aus dem Rahmen (fremde Kennung, `url(…)`, `expression`, `</style>`, riesige Zahl): Datei bleibt bytegleich, kein Auftrag an das Modell (T01, T04).
2. Schnell hintereinander zehn Handgriffe, dann sofort eine Nachricht an das Modell: Alle zehn stehen in der Datei, bevor das Modell liest (T02).
3. Datei im Editor geändert, danach „Rückgängig“: Die Änderung aus dem Editor geht nicht verloren (T02).
4. Zwei Fenster offen, beide ändern: beide zeigen denselben Stand, kein Handgriff verschwindet (T02, T04).
5. `<h1>Tom &amp; <em>Eva</em></h1>`: „Eva“ in „A < B“ ändern lässt `Tom &amp; ` bytegleich und schreibt `A &lt; B` (T01).

---

### T01: Handgriffe am Quelltext

**Dateien:** neu `src/core/design/ops.ts`; ändern `src/core/design/index.ts`; Test `test/design-ops.test.ts`

**Liefert:**
```ts
export type StyleName = "color" | "background" | "font-size" | "font-weight" | "text-align" | "border-radius" | "padding-block" | "padding-inline" | "margin-block-start" | "margin-block-end" | "width" | "height" | "left" | "top";
export type CanvasOp =
  | { op: "text"; id: string; part: number; text: string }
  | { op: "style"; id: string; set: Partial<Record<StyleName, string | number | null>> } // null entfernt; Zahl = px
  | { op: "move"; id: string; next: string; side: "before" | "after" }                   // nur unter Geschwistern
  | { op: "duplicate"; id: string }
  | { op: "delete"; id: string }
  | { op: "add"; shape: "text" | "rechteck" | "kreis"; left: number; top: number };      // nur Art „canvas“, siehe T05
export function parseOp(data: unknown): CanvasOp | undefined; // fremde Formen und Werte: undefined
export function applyOp(html: string, op: CanvasOp): string;  // wirft Error mit deutschem Grund
```

**Regeln:**
- Bereiche und Eltern mit zufälligen Marken bestimmen (Vorbild `elementSource` in `ids.ts`), danach nur ausschneiden und einsetzen. Alles außerhalb des betroffenen Bereichs bleibt bytegleich.
- `part` zählt die direkten Textstücke des Elements, die nicht nur aus Leerraum bestehen. Kindelemente und Kommentare trennen. Leerraum am Rand des Stücks bleibt. `text` wird maskiert (`&`, `<`, `>`), höchstens 5000 Zeichen, Zeilenumbrüche werden zu Leerzeichen.
- `style`: Farben nur `#rrggbb`, Zahlen ganz und 0 bis 4000 (`left`, `top`, Außenabstände −4000 bis 4000, `font-size` 8 bis 400), `font-weight` 400, 500, 600, 700 oder 800, `text-align` `left`, `center`, `right`. Andere Angaben im vorhandenen `style` bleiben, auch mit `;` und `:` in Anführungszeichen oder Klammern. Leeres `style` wird entfernt.
- `width` bei Webseite und App setzt zusätzlich `max-width:100%`. Dafür nimmt `applyOp` die Art nicht als Eingabe: Der Zusatz kommt immer, stört auf der festen Fläche aber nicht.
- `duplicate`: Kopie direkt dahinter, ohne `data-d` und ohne `id` (die Ablage vergibt neue Kennungen).
- Gründe: `Das Element gibt es nicht mehr.`, `Verschieben geht nur innerhalb desselben Bereichs.`, `Hier fehlt im Quelltext ein schließendes Tag. Lass das den Agenten richten.`
- `delete` und `duplicate` auf eine `section[data-ansicht]`: ablehnen mit `Ansichten ändert der Agent.`

- [ ] Tests schreiben und scheitern sehen:
```ts
const page = (body: string) => `<!doctype html><html><head><style>a>b{}</style></head><body>${body}</body></html>`;
const h1 = page(`<h1 data-d="2">Tom &amp; <em data-d="3">Eva</em> hier</h1>`);
expect(applyOp(h1, { op: "text", id: "3", part: 0, text: "A < B" })).toBe(h1.replace("Eva", "A &lt; B"));
expect(applyOp(h1, { op: "text", id: "2", part: 1, text: "da" })).toBe(h1.replace(" hier", " da"));
const list = page(`<ul data-d="1">\n<li data-d="2">a</li>\n<li data-d="3">b</li>\n</ul><p data-d="4">x</p>`);
expect(applyOp(list, { op: "move", id: "3", next: "2", side: "before" })).toMatch(/data-d="3">b<\/li>\s*<li data-d="2">/);
expect(() => applyOp(list, { op: "move", id: "4", next: "2", side: "after" })).toThrow("innerhalb desselben Bereichs");
expect(() => applyOp(page(`<ul data-d="1"><li data-d="2">a<li data-d="3">b</ul>`), { op: "delete", id: "2" })).toThrow("schließendes Tag");
const styled = page(`<b data-d="1" style="background:url('data:,a;b'); color:red">x</b>`);
expect(applyOp(styled, { op: "style", id: "1", set: { color: "#1a4fa0" } })).toContain("data:,a;b");
expect(applyOp(list, { op: "duplicate", id: "2" }).match(/data-d="2"/g)).toHaveLength(1);
for (const bad of [{ op: "style", id: "1", set: { color: "red;background:url(//x)" } }, { op: "style", id: "1", set: { position: "fixed" } }, { op: "style", id: "1", set: { width: 1e9 } }, { op: "delete", id: "1 2" }, { op: "text", id: "1", part: -1, text: "x" }, null]) expect(parseOp(bad)).toBeUndefined();
```
  Dazu: `null` entfernt genau eine Angabe; Verschieben an Anfang und Ende; ein Element auf sich selbst verschieben ändert nichts; Text in einem Knopf mit `<svg>` davor lässt das SVG unberührt; Tabellenzeilen tauschen.
- [ ] Umsetzen, Tests grün, Commit `feat(design): Handgriffe ändern den Quelltext`

### T02: Rückgängig, Reihenfolge, Fassung beim Verlassen

**Dateien:** ändern `src/client/web/design.ts`, `src/client/web/hub.ts`, `src/client/web/state.ts`; Test `test/ui/design-hub.test.ts`

**Braucht:** `parseOp`, `applyOp` aus T01.

**Liefert:**
```ts
// DesignDesk
edit(name: string, op: CanvasOp): Promise<History>;
step(name: string, direction: "undo" | "redo"): Promise<History>;
// History = { undo: boolean; redo: boolean }, auch in UiDesign als „history“
// ClientMessage
| { type: "design_edit_by_hand"; name: string; op: unknown }
| { type: "design_step_by_hand"; name: string; direction: "undo" | "redo" }
// UiEvent design_changed zusätzlich: history: History
```

**Regeln:**
- Alle Handgriffe laufen im Hub durch **eine** Warteschlange. `design_send`, `design_restore`, `design_close` und Ordnerwechsel warten, bis sie leer ist. Danach gilt die bestehende Sperre.
- Handgriffe gehen auch, während im Bereich „Agent“ etwas läuft; sie brauchen keine Grafikkarte. Nur ein laufender Auftrag an diesem Entwurf sperrt: `Der Entwurf wird gerade geändert.`
- `op` gilt als nicht vertrauenswürdig: `parseOp` im Hub, sonst Ablehnung `Unbekannter Handgriff.`
- Verlauf im Speicher, höchstens 50 ganze Stände je offenem Entwurf. Ein neuer Handgriff leert „wiederholen“. Gleicher Handgriff am gleichen Element mit denselben Eigenschaften innerhalb einer Sekunde zählt als einer.
- Steht auf der Platte etwas anderes als der zuletzt geschriebene Stand, wird der Verlauf geleert und `undo` abgelehnt: `Die Datei wurde inzwischen geändert.` Die Ablage sichert den fremden Stand wie bisher als Fassung.
- Nach Auftrag, Zurückholen und Öffnen ist der Verlauf leer.
- `design_close` und Ordnerwechsel rufen `save`; ohne Änderung entsteht keine Fassung. Handgriffe allein erzeugen keine.

- [ ] Tests schreiben und scheitern sehen: Punkte 1 bis 4 aus „Worauf die Abnahme besonders schaut“; zehn Handgriffe ohne `await` ergeben alle zehn Änderungen in Reihenfolge; `undo` dreimal und `redo` dreimal ergibt den bytegleichen Stand; Schließen nach Handarbeit legt genau eine Fassung an, zweimal öffnen und schließen keine weitere; abgelehnter Handgriff lässt Revision und Datei unverändert.
- [ ] Umsetzen, Tests grün, Commit `feat(design): Handgriffe mit Rückgängig`

### T03: Anfassen im Rahmen

**Dateien:** ändern `src/core/design/canvas.ts`, `src/core/design/preview.ts`; Test neu `test/design-canvas.test.ts`

**Liefert** (neue Formen, alle vom Empfänger geprüft):
```ts
export interface Inspect { // berechnete Werte des gewählten Elements
  color: string; background: string | null; fontSize: number; fontWeight: number; align: "left" | "center" | "right";
  radius: number; paddingBlock: number; paddingInline: number; marginStart: number; marginEnd: number;
  width: number; height: number; left: number; top: number;
  parts: string[]; before: string | null; after: string | null; sizable: boolean;
}
// Rahmen → Oberfläche: select bekommt „inspect: Inspect | null“; dazu
| { type: "canvas"; event: "op"; op: CanvasOp }
| { type: "canvas"; event: "step"; direction: "undo" | "redo" }
| { type: "canvas"; event: "settled" }            // nach restore ist alles an seinem Platz
// Oberfläche → Rahmen
| { type: "try"; id: string; set: Record<string, string | null> } // nur ansehen, z. B. beim Ziehen am Farbfeld
// restore zusätzlich: scale (für gleich große Griffe) und free (Art „canvas“)
```

**Regeln:**
- Auswahlrahmen, Griffe, Einfügelinie und Hilfslinien liegen in einem geschlossenen Schatten an einem eigenen Element am `<html>`; jeder Stil des Wirts mit `!important`. Sie stehen nie im Quelltext.
- **Ziehen** ab 4 px Weg. Webseite und App: Einfügelinie zwischen Geschwistern mit gleichem Elternteil, senkrecht oder waagerecht je nach Lage der Nachbarn; Loslassen sendet `move`. Am oberen und unteren Rand rollt die Seite mit.
- **Griff** rechts, unten und an der Ecke; bei Webseite und App nur Breite, außer bei Bild und Grafik. Inline-Elemente haben keinen Griff (`sizable: false`).
- **Text:** Doppelklick oder `Enter` öffnet das Textstück unter dem Zeiger, sonst das erste. `Enter` und Verlassen übernehmen, `Esc` verwirft. Eingefügt wird nur reiner Text. Unverändert sendet nichts.
- **Tastatur:** Pfeile wählen wie bisher; `Alt`+Pfeil verschiebt; `Entf` löscht; `Strg+D` dupliziert; `Strg+Z`, `Strg+Y`, `Strg+Umschalt+Z`. Beim Tippen im Text gelten sie nicht.
- Ziehen endet auch bei `pointercancel`, `blur` und wenn eine Bewegung ohne gedrückte Taste ankommt. `Esc` bricht ab und sendet nichts.
- `try` ändert nur den Rahmen und nur die Eigenschaften aus `StyleName`.
- Beim „Ansehen“ gibt es nichts davon.

- [ ] Tests im echten Chrome schreiben und scheitern sehen (Vorbild `test/design-preview.test.ts`; `BrowserPage` bekommt `drag(from, to)` und `type(text)`): Ziehen des dritten Listenpunkts über den ersten sendet `{ op: "move", id: "4", next: "2", side: "before" }`; Zeile statt Spalte ebenso; Text im Knopf mit Leerzeichen und `<b>`; `Esc` sendet nichts; `Strg+Z` beim Tippen sendet kein `step`; Griffe bleiben bei `div{display:none!important}` sichtbar; Loslassen außerhalb des Rahmens lässt nichts hängen.
- [ ] Umsetzen, Tests grün. **Einmal im echten Fenster** über den Rand der Vorschau ziehen und loslassen, Ergebnis in den Fortschritt schreiben. Commit `feat(design): Elemente im Rahmen anfassen`

### T04: Eigenschaften und ruhige Vorschau

**Dateien:** neu `src/client/web/ui/DesignProps.tsx`; ändern `DesignPreview.tsx`, `Design.tsx`, `Icon.tsx`, `styles.css`; Test `test/ui/design.test.tsx`

**Braucht:** Nachrichten aus T02 und T03.

**Regeln:**
- **Zwei Rahmen:** Der neue lädt unsichtbar, gewechselt wird erst bei `settled`, spätestens nach 1 s. Nachrichten zählen nur vom sichtbaren Rahmen, `ready` und `settled` nur vom ladenden. Kommt inzwischen eine neuere Revision, wird die ältere verworfen.
- `canvasMessage` prüft die neuen Formen: Zahlen endlich und begrenzt, höchstens 40 Textstücke zu je 5000 Zeichen, unbekannte Felder fallen weg. `op` geht ungeprüft weiter zum Hub, der prüft; aus dem Rahmen kann nie `design_send` entstehen.
- **Eigenschaftenfeld**, 232 px breit rechts der Vorschau, solange „Bearbeiten“ aktiv und das Fenster mindestens 1280 px breit ist. Darunter erscheint es unter der Vorschau, höchstens 40 % hoch, nur bei Auswahl. Ohne Auswahl steht dort: „Klick etwas an, um es zu ändern.“
- Inhalt: Text (ein Feld je Textstück), Farbe, Hintergrund mit „ohne“, Schriftgröße, Stärke, Ausrichtung, Ecken, Innenabstand, Außenabstand, Breite; dazu Vor, Zurück, Duplizieren, Löschen als Knöpfe. Fußzeile: „gilt für alle Breiten“.
- Zahlen gelten bei `Enter` oder Verlassen, Farben beim Schließen des Farbfelds; davor nur `try`. Ein Feld, in dem gerade getippt wird, überschreibt keine neue Revision.
- Rückgängig und Wiederholen als Knöpfe in der Leiste, gesperrt nach `history`. Die Leiste bleibt bei 720 px Vorschaubreite einzeilig.
- Läuft ein Auftrag am Entwurf, ist das Feld gesperrt.

- [ ] Tests schreiben und scheitern sehen: gefälschte Formen werden verworfen; Feld zeigt Werte aus `inspect`; gesperrt bei `running`; Rückgängig-Knöpfe nach `history`; jedes Feld hat eine Beschriftung.
- [ ] Umsetzen, Tests grün, im Fenster hell, dunkel, 1440, 1100 und 400 px ansehen. Commit `feat(ui): Eigenschaften und Rückgängig im Design`

### T05: Art „Canvas“

**Dateien:** ändern `store.ts`, `ops.ts`, `agent.ts`, `canvas.ts`, `capture.ts` (Aufruf), `design.ts`, `hub.ts`, `state.ts`, `DesignForm.tsx`, `DesignPreview.tsx`, `Design.tsx`; Tests in den vorhandenen Dateien

**Liefert:**
```ts
export type DesignKind = "webseite" | "app" | "canvas";
export interface DesignMeta { /* wie bisher */ size?: { width: number; height: number } } // nur und immer bei „canvas“, je 64 bis 4000
export function blankCanvas(title: string, size: { width: number; height: number }): string;
// design_create zusätzlich: size?, blank?: true
```

**Regeln:**
- Aufbau: `<main data-flaeche style="position:relative;width:…px;height:…px;overflow:hidden">`, jedes Element ein direktes Kind mit `position:absolute` und `left`, `top` in px.
- Formular: Art „Canvas – Plakat, Kachel, Schaubild“ mit Größe: Quadrat 1080 × 1080, Hochformat 1080 × 1350, Quer 1920 × 1080, A4 794 × 1123, eigene. Zusätzlicher Knopf **„Leer beginnen“**: legt an und öffnet, ohne Modell; der Zweck ist dann freiwillig.
- Ziehen setzt `left` und `top`, Griffe Breite und Höhe. **Hilfslinien** rasten auf 6 Bildschirmpunkte an Rand und Mitte der Fläche und der anderen Elemente ein; `Alt` beim Ziehen schaltet sie ab. `Alt`+Pfeil schiebt 1 px, mit `Umschalt` 10 px.
- `move` bedeutet hier Reihenfolge: „Nach vorn“ und „Nach hinten“.
- `add` legt mittig ab: Text „Text“ 40 px, Rechteck und Kreis 240 × 240. Außerhalb der Art „canvas“ abgelehnt.
- Vorschau passt die ganze Fläche ein, auch in der Höhe. Handy, Tablet, Desktop und Breitenfeld entfallen. PNG in genau der Größe der Fläche.
- Agent-Regeln für „canvas“: Größe nennen, Aufbau wie oben, keine Skripte, kein Text unter 14 px, nichts ragt über den Rand.
- Ein `design.json` mit unbekannter Art oder ohne gültige Größe erscheint wie bisher nicht in der Liste.

- [ ] Tests schreiben und scheitern sehen: „Leer beginnen“ löst keine Anfrage an das Modell aus und geht, während ein anderer Auftrag läuft; PNG misst genau 1080 × 1350; Einrasten an der Mitte bei 5 px Abstand, nicht bei 7; alte Entwürfe ohne `size` öffnen weiter; `add` bei Webseite wird abgelehnt.
- [ ] Umsetzen, Tests grün, Commit `feat(design): Canvas mit freier Anordnung`

### T06: Durchsicht und Abnahme

- [ ] README, Abschnitt „Webseiten und Apps entwerfen“: Handgriffe, Tasten, Canvas.
- [ ] Alle Tests in parallelen Teilen, dann eine Durchsicht des ganzen Zweigs durch einen frischen Prüfer mit der Liste oben; Funde in einem Durchgang mit Test zuerst beheben.
- [ ] **Ohne Modell**, in der Probe-exe: Webseite aus Stufe 2 öffnen, Text und Farbe ändern, Karten umsortieren, fünfmal rückgängig, schließen, wieder öffnen; Plakat leer beginnen und mit Text und zwei Formen bauen, PNG speichern; hell, dunkel, 400 px.
- [ ] **Mit Modell, erst nach Rückfrage wegen der GPU:** Nach Handarbeit einen Knopf ändern lassen, die Handarbeit steht noch; ein Plakat entwerfen lassen und ein Element selbst verschieben.
- [ ] Nutzer fragen, ob gemergt, die exe gebaut und gepusht werden soll.
