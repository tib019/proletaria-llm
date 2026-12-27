# Design-Feinschliff (Stufe 4) – Bauplan

> **Für die Umsetzung:** Aufgabe für Aufgabe mit superpowers:executing-plans (oder superpowers:subagent-driven-development).

**Ziel:** Logos in drei Richtungen entwerfen und vergleichen, das Ergebnis vom Programm nachmessen lassen, eigene Bilder und einen eigenen Stil verwenden, und alles in brauchbaren Formaten herausbekommen.

**Aufbau:** Eine Variante ist eine gewöhnliche Fassung; „diese nehmen“ ist das vorhandene Zurückholen. Bilder liegen als Dateien neben dem Entwurf, der Quelltext nennt nur ihren Namen, erst Vorschau und Export betten sie ein. Gemessen wird im unsichtbaren Browser aus Stufe 2.

**Technik:** TypeScript, Bun 1.5 (`HTMLRewriter`), React 19, DevTools-Protokoll. Keine neuen Pakete.

**Entwurf:** `docs/superpowers/specs/2026-12-26-bilder-und-design-design.md`, Teil 2. Bei Widerspruch gilt der Entwurf.

**Nicht in dieser Stufe:** Schrift im Logo in Umrisse umwandeln, Bilder zuschneiden, Bilder erzeugen, eigene Schriftdateien, Varianten nachträglich zu einem bestehenden Entwurf.

## Gemessen am 27.12.2026 (Chrome, Bun 1.5)
- PNG mit durchsichtigem Grund: `Emulation.setDefaultBackgroundColorOverride` mit `a: 0` und `clip.scale`; 16 bis 1024 px genau, Farbtyp 6, je 30 bis 60 ms.
- `Page.printToPDF` geht mit der abgeschotteten Seite: A4 mit Umbruch und eine Seite in eigener Größe, je unter 50 ms.
- Verschieben in einer gedrehten `<g>`: Bildschirmweg mit der Umkehrung von `parentNode.getScreenCTM()` umgerechnet trifft genau.
- Kennungen, Textänderung und Löschen arbeiten in SVG schon richtig, auch bei `<circle …/>`.
- Farben kommen berechnet auch als `oklch(…)`. Für den Kontrast umrechnen wie `hex` in `canvas.ts`.
- Aus Stufe 3: Meldet das Werkzeug gemessene Überlappungen zurück, bessert das Modell selbst nach (1 von 1 Fall).
- Aus dem Entwurf: ein Logo 39 s, Nachbessern mit eigenem Screenshot 34 s.

## Entscheidungen
- **Varianten sind Fassungen.** `design.json` merkt sich nur deren Nummern. Nichts geht verloren, wenn eine gewählt wird, und es braucht keine zweite Ablage.
- **Jede Variante bekommt eine feste Richtung.** Ohne Vorgabe entwirft das Modell dreimal fast dasselbe. Logo: Bildzeichen mit Namen, reine Wortmarke, Monogramm. Sonst: ruhig und sachlich, kräftig und plakativ, warm und erzählend.
- **Messen immer, ansehen nur beim ersten vollständigen Entwurf.** Befunde gehen wie heute mit dem Ergebnis des Werkzeugs zurück und kosten fast nichts. Der Blick auf den Screenshot kostet rund eine halbe Minute, bei Varianten entfällt er deshalb.
- **Schrift im Logo bleibt Schrift.** Ohne die Schriftart sieht das SVG auf einem anderen Rechner anders aus; PNG und ICO nicht. Die Oberfläche sagt das beim SVG dazu.
- **Der Stil wird vorgegeben und nachgemessen, nicht erzwungen.** Das Programm setzt den Block `:root` mit den Variablen selbst ein; ob das Modell sie benutzt, sagt eine Regel.
- **PDF:** Webseite in A4 mit Umbruch, Canvas eine Seite in ihrer Größe, App eine Seite je Ansicht.

## Regeln für jede Aufgabe
- Pfade ab Repo-Ordner; `src/…` und `test/…` meinen `proletariallm/…`. Importe in `src` mit `@/`, in `ui/` relativ.
- Test zuerst, scheitern sehen, dann Code. Kein `any`, kein `dangerouslySetInnerHTML`.
- `src/client/web/ui` und `state.ts` laufen im Browser: aus `core` und `shared` nur Typen importieren.
- Texte deutsch, kurz, echte Umlaute. Alte Entwürfe öffnen unverändert weiter.
- Alles Bedienbare geht auch per Tastatur und ist bei 400 px Breite erreichbar.
- Arbeitsordner `proletaria-llm-design`, Zweig `feat/design-feinschliff`. Kein Merge und kein Push ohne Ansage des Nutzers.
- **GPU:** Nur T08 braucht das Modell. Vorher den Nutzer fragen.

## Prüfbefehle
Aus `proletariallm/`; die Testteile laufen nebeneinander. Für die ganze Suite `test/` auf fünf gleichzeitige Läufe verteilen (rund 30 s).
```bash
bunx tsc --noEmit
bun test test/design.test.ts test/design-ops.test.ts test/design-agent.test.ts
bun test test/design-canvas.test.ts test/design-preview.test.ts test/design-window.test.ts
bun test test/ui
```

## Worauf die Abnahme besonders schaut
1. Zwischen Variante 1 und 3 wird angehalten: Die fertigen bleiben und lassen sich nehmen (T02).
2. Ein SVG aus dem Export enthält kein Skript, kein `on…`, kein `data-d` und lädt nichts nach (T01).
3. Ein Bildname im Quelltext mit `../` oder von einem anderen Entwurf: wird nicht eingebettet, nichts außerhalb des Ordners gelesen (T05).
4. Der Quelltext, den das Modell liest, enthält auch mit drei Fotos kein `data:` von diesen Bildern (T05).
5. Kein Browser installiert: Entwerfen geht ohne Messung weiter, der Export nennt den Grund (T01, T04).

---

### T01: Art „Logo“ und alle Exporte

**Dateien:** neu `src/core/design/export.ts` (nimmt `exportHtml` und `capturePng` auf); ändern `store.ts`, `agent.ts`, `tools.ts`, `capture.ts`, `design.ts`, `server.ts`, `hub.ts`, `state.ts`, `DesignForm.tsx`, `Design.tsx`; Tests `test/design-export.test.ts`, `test/design-agent.test.ts`, `test/ui/design.test.tsx`

**Liefert:**
```ts
export type DesignKind = "webseite" | "app" | "canvas" | "logo";
export type ExportFormat = "html" | "png" | "pdf" | "svg" | "ico";
export function exportFormats(kind: DesignKind): ExportFormat[]; // logo: svg, png, ico; sonst: html, png, pdf
export function logoSvg(html: string): string;                   // eigenständiges SVG, wirft ohne <svg data-logo>
export async function logoPng(html: string, size: 512 | 1024): Promise<Buffer>; // durchsichtig, quadratisch, Logo mittig
export async function logoIco(html: string): Promise<Buffer>;    // 16, 32, 48, 256 als PNG im ICO
export async function designPdf(html: string, kind: DesignKind, size?: CanvasSize): Promise<Buffer>;
```

**Regeln:**
- Aufbau: genau ein `<svg data-logo viewBox="0 0 B H">` im `body`, Breite und Höhe der `viewBox` je 64 bis 2000. `design_write` und `design_edit` lehnen anderes mit Grund ab, wie heute bei `data-flaeche`.
- Agent-Regeln für „logo“: höchstens drei Farben, erkennbar bei 32 px, keine Verläufe, Schatten, Filter oder Fotos, Farben als Attribut am Element, kein `<style>`, Text als `<text>` mit Systemschrift. Die Regeln für Schriftgrößen, Abstände und 390 px entfallen.
- `logoSvg` setzt `xmlns`, entfernt `data-d`, `data-logo`, `script`, `foreignObject`, alle `on…`, und Verweise, die nicht mit `#` beginnen.
- Vorschau: Logo eingepasst auf hellem und auf dunklem Grund (Umschalter), dazu klein in 32 px. Das ist nur Anzeige und steht nicht im Entwurf.
- Beim SVG mit `<text>` steht daneben: „Enthält Schrift. Für andere Rechner lieber PNG.“
- Export wird ein Menü mit den Formaten der Art. PNG beim Logo in 512 und 1024, sonst wie heute. Der Name der Datei nennt Entwurf und Größe.
- PDF druckt mit Hintergrund. Bei der App erscheint jede Ansicht auf einer eigenen Seite in Handybreite.

- [ ] Tests schreiben und scheitern sehen: `logoSvg` mit `onload`, `script`, `href="https://…"` und `href="#a"` behält nur `#a`; Ecke des PNG hat Deckkraft 0 und Bild misst 1024; ICO beginnt mit `00 00 01 00 04 00` und jeder Eintrag zeigt auf ein PNG passender Größe; PDF einer App mit drei Ansichten hat drei Seiten, das einer Canvas eine; Entwurf ohne `data-logo` wird nicht geschrieben; „logo“ mit Format `html` antwortet mit 404 und Grund.
- [ ] Umsetzen, Tests grün, Commit `feat(design): Logo und Export als SVG, ICO und PDF`

### T02: Varianten

**Dateien:** ändern `store.ts`, `tools.ts`, `agent.ts`, `design.ts`, `hub.ts`, `state.ts`, `DesignForm.tsx`, `Design.tsx`, `styles.css`; neu `src/client/web/ui/DesignVariants.tsx`; Tests `test/ui/design-hub.test.ts`, `test/ui/design.test.tsx`

**Braucht:** `DesignKind` aus T01.

**Liefert:**
```ts
export interface DesignMeta { /* wie bisher */ variants?: number[] } // Nummern der Fassungen, solange keine gewählt ist
// design_create zusätzlich: variants?: 1 | 3   (Vorgabe: Logo 3, sonst 1; nicht mit blank)
| { type: "design_pick"; name: string; version: number }
// UiDesign zusätzlich: variants?: { ready: number[]; total: number; title: string[] }
export function variantBrief(kind: DesignKind, index: number): { title: string; text: string };
```

**Regeln:**
- Die Aufträge laufen nacheinander als ein Lauf: Anhalten beendet alle. Jeder beginnt mit leerem Gespräch und sieht den Entwurf als leer, darf also ohne `replace_all_content` schreiben. Nach jedem wird eine Fassung gespeichert und die Nummer gemerkt.
- Scheitert eine Variante oder schreibt sie nichts, geht es mit der nächsten weiter; ein Hinweis nennt sie.
- Bis zur Wahl zeigt der Bereich die Varianten nebeneinander: Titel der Richtung, Vorschau, Knopf „Diese nehmen“. Fertige erscheinen sofort, für die übrigen steht „entsteht …“. Unter 1000 px Breite untereinander.
- `design_pick` holt die Fassung über `restore` zurück, löscht `variants` und behält nur das Gespräch dieser Variante. Geht erst, wenn nichts mehr läuft. Danach verhält sich alles wie ein gewöhnlicher Entwurf; die anderen stehen unter „Fassung“.
- Wird der Entwurf ungewählt geschlossen und wieder geöffnet, ist der Vergleich wieder da.
- Hinweis während des Laufs: bei drei Logos „Dauert zusammen etwa zwei bis vier Minuten.“

- [ ] Tests schreiben und scheitern sehen: drei Anfragen mit drei verschiedenen Richtungen, keine enthält den Quelltext der vorigen; Anhalten nach der ersten lässt genau eine wählbar; eine gescheiterte mittlere ergibt zwei wählbare; Wählen legt eine neue Fassung an, löscht keine und leert `variants`; Wählen einer Nummer, die keine Variante ist, wird abgelehnt.
- [ ] Umsetzen, Tests grün, im Fenster bei 1440 und 400 px ansehen. Commit `feat(design): Varianten vergleichen und wählen`

### T03: Logo von Hand ändern

**Dateien:** ändern `ops.ts`, `canvas.ts`, `DesignProps.tsx`, `DesignPreview.tsx`; Tests `test/design-ops.test.ts`, `test/design-canvas.test.ts`

**Braucht:** `data-logo` aus T01.

**Liefert:**
```ts
| { op: "transform"; id: string; matrix: [number, number, number, number, number, number] } // wird vor das Vorhandene gesetzt
// StyleName zusätzlich: "fill" | "stroke"   (#rrggbb oder "none")
// Inspect zusätzlich: fill: string | null; stroke: string | null; svg: boolean
```

**Regeln:**
- Nur Elemente innerhalb von `svg[data-logo]`; in Grafiken anderer Entwürfe bleibt es beim bisherigen Verhalten.
- Ziehen verschiebt frei mit Hilfslinien an Rand und Mitte der `viewBox` und der anderen Elemente. Der Griff an der Ecke vergrößert im Verhältnis um die gegenüberliegende Ecke. `Alt`+Pfeil schiebt eine Einheit der `viewBox`, mit `Umschalt` zehn.
- Beginnt `transform` schon mit `matrix(…)`, wird ausmultipliziert, sonst davorgesetzt. So wächst das Attribut nicht mit jedem Zug. Zahlen auf drei Stellen gerundet; nur endliche Werte bis 10 000, Maßstab nie 0.
- Text wird per Doppelklick getippt, dafür liegt ein gewöhnliches Eingabefeld über dem Element (im `<text>` selbst geht `contenteditable` nicht).
- Das Eigenschaftenfeld zeigt für SVG: Füllung, Linie, Text, Schriftgröße, „Nach vorn“, „Nach hinten“, Duplizieren, Löschen. Abstände und Ecken entfallen.
- Eine Gruppe wird als Ganzes gezogen; Doppelklick wählt das Element darin.

- [ ] Tests schreiben und scheitern sehen: Ziehen um 50 px in einer um 20° gedrehten Gruppe verschiebt das Bild um 50 px; zweimal ziehen ergibt ein einziges `matrix(…)`; Füllung ändern lässt die anderen Attribute bytegleich; `transform` außerhalb eines Logos wird abgelehnt; `matrix` mit `NaN` oder fünf Werten auch.
- [ ] Umsetzen, Tests grün, Commit `feat(design): Logo von Hand ändern`

### T04: Selbstkontrolle

**Dateien:** neu `src/core/design/check.ts` (nimmt `textClashes` auf); ändern `tools.ts`, `agent.ts`, `design.ts`, `hub.ts`, `state.ts`, `DesignForm.tsx`; Tests `test/design-check.test.ts`, `test/design-agent.test.ts`

**Liefert:**
```ts
export interface Finding { kind: "ueberdeckt" | "rand" | "ueberlauf" | "kontrast" | "kennung"; text: string } // Text fertig auf Deutsch
export async function checkDesign(html: string, kind: DesignKind, size?: CanvasSize): Promise<Finding[]>; // höchstens 8, Reihenfolge wie oben
export async function screenshotForModel(html: string, kind: DesignKind, size?: CanvasSize): Promise<Buffer>; // längste Kante höchstens 1280
```

**Regeln:**
- **Gemessen wird:** überdeckte Texte; Text über dem Rand (Canvas, Logo); seitlicher Überlauf bei 390 px (Webseite, App); Kontrast unter 4,5:1, ab 24 px oder fett ab 19 px unter 3:1; doppelte `id`. Bei der App jede Ansicht einzeln.
- Kontrast nur bei einfarbigem Grund: die Vorfahren hochgehen bis zur ersten deckenden Farbe. Liegt ein Bild oder Verlauf dazwischen, keine Aussage. Verstecktes zählt nicht.
- Überlauf nennt das verursachende Element, nicht jeden Vorfahren. Bereiche, die absichtlich rollen, zählen nicht.
- Befunde gehen nach jedem Schreiben mit dem Ergebnis des Werkzeugs zurück, wie bisher bei der Canvas.
- **Ansehen:** Hat der Lauf einen ganzen Entwurf geschrieben (`design_write`), ist es keine Variante, versteht das Modell Bilder und ist es nicht abgeschaltet, folgt genau eine Runde mit Screenshot und offenen Befunden: „So sieht dein Entwurf aus. Bessere höchstens fünf Dinge mit design_edit nach. Ist alles gut, ändere nichts.“ Der Schritt heißt im Gespräch „Selbst geprüft“, der Auftragstext erscheint nicht als Nachricht des Nutzers.
- Abschalten im Formular („Nach dem ersten Entwurf selbst prüfen“, an). Steht in `design.json` als `check: false`.
- Fehler bei Messung oder Screenshot beenden den Lauf nie.

- [ ] Tests schreiben und scheitern sehen: je Befund eine Seite mit und eine ohne; hellgrau auf weiß gemeldet, weiß auf Rot in `oklch` nicht; Tabelle in `overflow-x:auto` nicht; zweite, versteckte Ansicht einer App wird gemeldet; Ansehen läuft genau einmal, nicht nach `design_edit`, nicht bei Varianten, nicht bei `check: false`, nicht ohne Bildmodell; ohne Browser läuft der Auftrag durch.
- [ ] Umsetzen, Tests grün, Commit `feat(design): prüft den Entwurf selbst`

### T05: Eigene Bilder im Entwurf

**Dateien:** neu `src/core/design/pictures.ts`; ändern `store.ts`, `ops.ts`, `preview.ts`, `export.ts`, `agent.ts`, `design.ts`, `hub.ts`, `state.ts`, `Design.tsx`, `DesignProps.tsx`; Tests `test/design-pictures.test.ts`, `test/ui/design-hub.test.ts`

**Braucht:** `export.ts` aus T01.

**Liefert:**
```ts
// Ablage: design/<name>/bilder/<16 Hexzeichen>.<png|jpg|webp|gif|svg>
export async function savePicture(dir: string, bytes: Uint8Array): Promise<string>;       // gibt "bilder/…" zurück
export async function inlinePictures(html: string, dir: string): Promise<string>;         // Namen werden zu data:
| { op: "picture"; src: string; replace?: string; after?: string; left?: number; top?: number }
| { type: "design_picture"; name: string; image: UiUpload; selected?: string }            // Nachricht an den Hub
```

**Regeln:**
- Nur der Hub erzeugt die Handlung `picture`; aus dem Rahmen wird sie abgelehnt.
- Einfügen: Ist ein `<img>` gewählt, wird es ersetzt; sonst kommt das Bild hinter das gewählte Element, ohne Auswahl ans Ende von `main`, auf der Canvas mittig. Höchstens die Breite der Umgebung, `alt=""` mit Feld „Bildbeschreibung“ im Eigenschaftenfeld.
- Eingebettet werden nur Namen genau dieser Form aus genau diesem Ordner, in `src`, `href` von `<image>` und in `url(…)`. Fehlt die Datei, bleibt der Name stehen und die Messung meldet „Bild fehlt“.
- Zusammen höchstens 20 MB je Entwurf. Dateien werden nie gelöscht, weil alte Fassungen sie brauchen.
- Vorschau, PNG, PDF und HTML-Export betten ein. `design_read` und das gewählte Element zeigen dem Modell nur den Namen.
- Das Modell bekommt die Liste der vorhandenen Bilder mit Breite × Höhe und die Regel, nur diese zu verwenden. Angehängte Vorlagen werden nicht von selbst zu Bildern im Entwurf.
- Neben „Fassung“ ein Knopf „Bild“; Ziehen einer Datei auf die Vorschau und Einfügen aus der Zwischenablage gehen auch.
- SVG kommt nur vom Programm selbst (T06), nie als Datei des Nutzers.

- [ ] Tests schreiben und scheitern sehen: `bilder/../../design.json` und ein Name aus einem anderen Entwurf werden nicht eingebettet; Anfrage an das Modell enthält den Namen und kein `;base64,`; exportiertes HTML enthält das Bild und keinen Namen mehr; dasselbe Bild zweimal ergibt eine Datei; Rückgängig nimmt das Einfügen zurück; alte Fassung zeigt ihr Bild weiter.
- [ ] Umsetzen, Tests grün, Commit `feat(design): Eigene Bilder einfügen`

### T06: Eigener Stil

**Dateien:** neu `src/core/design/style.ts`, `src/client/web/ui/DesignStyle.tsx`; ändern `agent.ts`, `tools.ts`, `design.ts`, `server.ts`, `hub.ts`, `state.ts`, `Design.tsx`, `DesignForm.tsx`, `DesignProps.tsx`; Tests `test/design-style.test.ts`, `test/ui/design.test.tsx`

**Braucht:** `logoSvg` aus T01, `savePicture` aus T05, `hex`-Umrechnung aus T04.

**Liefert:**
```ts
export interface DesignStyle {
  colors: { grund: string; flaeche: string; text: string; akzent: string }; // #rrggbb
  fonts: { titel: FontName; text: FontName }; radius: number;               // radius 0 bis 64
  logo?: string;                                                             // Name eines Entwurfs der Art „logo“
}
export type FontName = "system" | "serif" | "schmal" | "schreibmaschine";
export function styleBlock(style: DesignStyle): string;                      // <style data-stil>:root{--grund:…}</style>
export async function styleFrom(html: string): Promise<DesignStyle>;         // Vorschlag aus einem fertigen Entwurf
| { type: "design_style"; style: DesignStyle | null }                        // null löscht
```

**Regeln:**
- Ablage `design/stil.json`. Unlesbares oder Ungültiges gilt als nicht vorhanden und wird nicht überschrieben, bevor der Nutzer neu speichert.
- Gibt es einen Stil, setzt `design_write` den Block selbst in den `head`; einen mitgebrachten `style[data-stil]` ersetzt es. Der Prompt nennt die Variablen und verlangt, nur sie für Farben und Schriften zu benutzen. Bestehende Entwürfe ändern sich nicht.
- Beim Logo gibt der Prompt nur die Farben als Werte vor, einen Block gibt es dort nicht.
- Hat der Stil ein Logo, legt das Programm es beim Anlegen als `bilder/….svg` in den Entwurf und nennt es dem Modell.
- `styleFrom` misst im Browser: häufigste Grund- und Textfarbe nach Fläche, Farbe des größten Knopfs oder Links, Schriften von Überschrift und Absatz, Ecken des Knopfs. Das Ergebnis füllt nur das Formular; gespeichert wird erst per Knopf.
- Oberfläche: auf der Startseite des Bereichs ein Abschnitt „Stil dieses Ordners“ mit Farbfeldern, Schriftwahl, Ecken, Logo und kleiner Probe. Im offenen Entwurf „Als Stil übernehmen“. Im Formular „Stil verwenden“ (an, wenn es einen gibt).
- Das Eigenschaftenfeld bietet die vier Stilfarben als Knöpfe an.

- [ ] Tests schreiben und scheitern sehen: Farbe `red;}` und Schrift außerhalb der Liste werden abgelehnt; neuer Entwurf enthält genau einen Block, auch wenn das Modell einen eigenen mitschickt; `styleFrom` erkennt die vier Farben einer Seite mit bekannten Werten; ohne Stil ist die Anfrage an das Modell gleich wie heute; „Stil verwenden“ aus lässt den Block weg.
- [ ] Umsetzen, Tests grün, im Fenster hell und dunkel ansehen. Commit `feat(design): Eigener Stil je Ordner`

### T07: An Agent übergeben

**Dateien:** ändern `Design.tsx`, `App.tsx`; Test `test/ui/design.test.tsx`

**Regeln:**
- Im Exportmenü „An Agent übergeben“. Wechselt in den Bereich „Agent“ und legt einen Entwurf der Nachricht ins Eingabefeld, gesendet wird nichts: „Bau den Entwurf `design/<name>/entwurf.html` in dieses Projekt ein. Attribute data-d, data-stil und data-flaeche gehören zum Programm und kommen nicht mit. Bilder liegen in `design/<name>/bilder/`.“ Der letzte Satz nur, wenn es Bilder gibt; beim Logo steht statt „Bau … ein“ „Verwende das Logo aus …“.
- Steht im Eingabefeld schon etwas, kommt der Text darunter, nichts wird überschrieben.

- [ ] Tests schreiben und scheitern sehen: Text je Art; vorhandener Text bleibt; es entsteht keine Nachricht an den Hub. Umsetzen, Tests grün, Commit `feat(ui): Entwurf an den Agenten übergeben`

### T08: Durchsicht und Abnahme

- [ ] README: Logo, Varianten, Selbstprüfung, eigene Bilder, Stil, Exportformate.
- [ ] Alle Tests in fünf parallelen Teilen, dann eine Durchsicht des ganzen Zweigs durch einen frischen Prüfer mit der Liste oben; Funde in einem Durchgang mit Test zuerst beheben.
- [ ] **Ohne Modell**, in der Probe-exe mit dem **echten** Benutzerordner erst nach Rückfrage, sonst aus dem Quelltext: Chrome startet mit künstlichem Benutzerordner nicht. Vorher `~/.proletaria/app.json` und `trusted.json` sichern und danach zurücklegen. Logo von Hand ändern und in allen Formaten speichern, SVG in einem anderen Programm öffnen, ICO im Explorer ansehen.
- [ ] **Mit Modell, erst nach Rückfrage wegen der GPU** (rund zehn Minuten): drei Logos für einen Lesekreis, eins wählen und ändern lassen; Stil daraus übernehmen; Webseite mit diesem Stil, eigenem Foto und Selbstprüfung; Zeiten notieren und die Hinweise in der Oberfläche danach richten.
- [ ] Nutzer fragen, ob gemergt, die exe gebaut und gepusht werden soll.
