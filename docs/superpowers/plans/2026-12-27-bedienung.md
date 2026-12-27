# Bauplan: Bedienung

**Spec:** `docs/superpowers/specs/2026-12-27-bedienung-design.md` (zuerst lesen)
**Ordner:** `C:/Users/tobia/Documents/proletaria-llm-bedienung/proletariallm`, Branch `feat/bedienung`. TypeScript, Bun, React 19.

## Gilt für jede Aufgabe

- Erst den fehlschlagenden Test, dann der Code. Muster: `test/ui/*.test.ts(x)`, Oberfläche mit `renderToStaticMarkup`.
- Stil des Repos: knappe Funktionen, deutsche Texte und Kommentare (nur das Warum), Umlaute, keine neuen Abhängigkeiten. Farben nur über vorhandene CSS-Variablen. Hell und dunkel, Tastatur, `aria-*`.
- Nur die Dateien der eigenen Aufgabe ändern. `styles.css` teilen sich alle: nur mit Edit, eigene Regeln als ein Block am Ende des passenden Abschnitts, nie die Datei neu schreiben.
- Prüfen mit `bun run check` und `bun test <eigene Testdatei>`. Nicht die ganze Testreihe starten: Nebenan läuft Unreal.
- **Keine GPU:** kein Ollama, kein Modellaufruf, kein Browser- oder Render-Start. Nur Anbieter `stub-local`.
- Nichts in `~/.proletaria` anfassen; Tests nutzen `tempDir()`. Kein Commit, kein Push, kein `git stash`, kein Build. Keine fremden Prozesse beenden.
- Meldet `bun run check` Fehler in Dateien anderer Aufgaben, nicht dort reparieren, sondern im Bericht nennen.

## T1 Chatliste absichern

Dateien: `ui/Sessions.tsx`, `ui/Sidebar.tsx`, `ui/Menu.tsx`, `src/client/web/sessions.ts`, `src/client/web/history.ts`, `src/core/context/git.ts`, `src/client/desktop/system.ts`. Tests: `test/ui/sessions.test.ts`, `test/ui/sessions-view.test.tsx`, `test/ui/shell.test.tsx`, `test/ui/history.test.ts`.

Der Code steht schon, es fehlen Tests und Gestaltung. Fehler, die die Tests finden, dort beheben.

- `currentBranch`: Branch mit Schrägstrich, losgelöster HEAD (7 Zeichen), Worktree (`.git` als Datei, relativer und absoluter Pfad), kein Repo → `undefined`.
- Umbenennen: Titel erscheint in `listSessions`, `updatedAt` bleibt; leer, nur Leerzeichen, über 80 Zeichen → Fehler. Der Titel der offenen Sitzung überlebt den nächsten Auftrag (`createUiHub` mit `stub-local`).
- Löschen: Datei weg; die offene Sitzung → es ist eine neue offen und die alte Datei bleibt weg; Kennung `../../x` → Fehler, nichts gelöscht; während eines Auftrags die offene → Fehler „arbeitet noch“.
- `FolderSwitch`: Chat aus bekanntem Projekt öffnet Projekt und Chat; unbekannter Ordner → Fehler, Projekt bleibt; Umbenennen und Löschen in anderem Projekt wechselt nicht.
- `rememberFolder`/`knownProjects(file)`: altes Format `{folder}` wird gelesen, doppelte (Groß/Klein unter Windows) nur einmal, fehlende Ordner fehlen, höchstens 30.
- Ansicht: Projekt → Branch → Chat, „Ohne Branch“ zuletzt, ohne Git keine Zwischenüberschrift, fremde Projekte zugeklappt, Knopf „Mehr zu …“.
- CSS für `.menu` (schwebend, `--surface`, Rahmen, Schatten, `z-index`; Einträge mit Symbol, Text und rechts `.value`), `.session-row` (Mehr-Knopf erscheint bei Hover, Fokus und `data-open`), `.project`, `.branches`, `.branch-name`, `.rename`, `.confirm-delete`. Das Menü darf in der scrollenden Seitenleiste nicht abgeschnitten werden, auch beim letzten Chat. `.chevron` dreht bei `aria-expanded=true`.

## T2 Plus-Menü

Dateien: `ui/Composer.tsx`, neu `ui/PlusMenu.tsx`, `ui/Chat.tsx`, `ui/Palette.tsx`, `ui/App.tsx`, `ui/images.ts`, `src/client/web/server.ts`. Tests: `test/ui/plus-menu.test.tsx`, `test/ui/uploads.test.ts`.

Vorhanden: `Menu` in `ui/Menu.tsx`, Symbole in `ui/Icon.tsx`, Backend `attach`, `pickFolder`, `issues`, `extensions` in `UiBackend`.

Server, alle hinter der bestehenden Anmeldung; bei POST ist der `Origin`-Kopf Pflicht (sonst 403):

- `POST /api/attach?name=` Rohdaten → `{path}`; über 25 MB (`MAX_FILE_BYTES`) → 413, schon anhand `content-length`.
- `POST /api/pick-folder` → `{path: string|null}`; Zeitgrenze der Verbindung aufheben (`self.timeout(request, 0)`).
- `GET /api/issues` → `IssueList`, Zeitgrenze 60 s.
- `POST /api/extensions/inspect` FormData: je Datei ein Feld `file`, daneben gleich viele Felder `path` → `inspect`; Grenze 60 MB (413).
- `POST /api/extensions/install` JSON `{token, programs}`, `POST /api/extensions/remove` JSON `{kind, name}` → `{message}`; Zeitgrenze 120 s. `kind` prüfen.
- Fehler: Text der Meldung mit Status 400.

Oberfläche, nur im Composer des Agenten (mit `status`); der Composer im Design behält den Bildknopf:

- Plus-Knopf („Hinzufügen“) statt des Bildknopfs. Einträge: „Dateien oder Fotos hinzufügen“ (rechts `Strg+U`), „Ordner hinzufügen“ (nur wenn `info.folders`), „GitHub-Issue importieren“ (gesperrt mit Grund, wenn `!info.github`), „Slash-Befehle“, „Plugins“ (rechts Anzahl oder „n nicht verbunden“ bei MCP-Fehlern, ›), „Berechtigungsmodus“ (rechts `modeLabel`, ›).
- ›-Einträge öffnen eine zweite Seite im selben Menü mit „Zurück“. Plugins: „Hochladen und verwalten“ → Einstellungen, darunter die Plugins; Klick öffnet die Suche mit `/<name>:`. Modus: `MODES`, der aktive markiert; `risky` erst nach Bestätigung im Menü (Text wie in `Settings.tsx`).
- Issues werden erst beim Öffnen dieser Seite geladen (lädt / Fehler / „Keine offenen Issues“). Wahl hängt an den Text an: `Sieh dir das GitHub-Issue #<n> in <repo> an („<Titel>“) und setze es um.` Vorhandener Text bleibt.
- Dateien: PNG, JPEG, WebP, GIF wie bisher als Bild, alles andere über `/api/attach`; auch beim Ablegen per Maus. Höchstens 10 Anhänge. Angehängtes steht als Chip mit Entfernen über dem Text. Beim Senden wird angefügt: `\n\nAngehängt:\n- Datei: <pfad>\n- Ordner: <pfad>`. Reine Funktion `withAttachments(text, attachments)`. Anhänge allein lassen sich senden. Mit `/plan` → Hinweis „/plan nimmt keine Anhänge an.“ und kein Senden. Während des Hochladens ist Senden gesperrt.
- Strg+U wirkt, solange der Agent-Bereich sichtbar ist (`checkVisibility`), und unterdrückt die Quelltextansicht.
- `Palette` bekommt `initial?: string`; „Slash-Befehle“ und getipptes `/` öffnen sie mit `/`. `onSearch(initial?: string)`.
- `App` reicht `info` an `Chat` → `Composer` weiter und lädt `info` auch neu, wenn `changes` steigt (Ereignis `sessions_changed`).

## T3 Design-Prompt

Dateien: `ui/Design.tsx` nur `Start`, `ui/DesignForm.tsx`, neu `ui/designPrompt.ts`, `src/client/web/hub.ts` nur `MAX_DESIGN_PURPOSE`. Tests: `test/ui/design-prompt.test.ts`, `test/ui/design.test.tsx`.

- `designPrompt.ts`: `kindFrom(text): UiDesignKind` (Wortgrenzen, ohne Groß/Klein: Logo/Signet/Wortmarke → logo; Flyer/Plakat/Poster/Banner/Post/Folie/Visitenkarte/Einladung/Canvas → canvas; App/Dashboard/Oberfläche → app; Webseite/Website/Seite/Homepage → webseite; bei mehreren zählt das zuerst genannte; sonst webseite), `sizeFrom(text)` (Flyer/Plakat/Poster/Einladung → 794×1123, Folie/Banner → 1920×1080, sonst 1080×1080), `titleFrom(text)` (erster Satz ohne „entwirf/entwerfe/erstelle/mach/bau (mir) (bitte) ein(e/en)“, erster Buchstabe groß, an Wortgrenze auf 60 Zeichen, nie leer: „Entwurf“), `promptRequest(text, images, kind?)` → `design_create` mit `variants` 1 (Logo 3).
  Beispiel: „entwerfe eine tattoo seite fuer das tattoo buisness meiner freundin im stil dark. es soll modern sein“ → webseite, Titel „Tattoo seite fuer das tattoo buisness meiner freundin im“, Zweck der ganze Text.
- `Start`: Überschrift „Was soll ich entwerfen?“, darunter `Composer` mit `onSend` (Platzhalter „Beschreibe, was du willst: wofür, für wen, in welchem Stil“), darunter Segmente mit „Automatisch“ als Vorgabe und Webseite/App/Canvas/Logo. Dann `<details>` „Genauer festlegen“ mit dem `DesignForm`; „Neuer Entwurf“ ist dort die Überschrift.
- Wird der Auftrag abgelehnt (`problem`), steht der Text samt Bildern wieder im Feld. Der letzte Auftrag wird dafür in `Start` gemerkt.
- `MAX_DESIGN_PURPOSE` und `maxLength` im Formular auf 6000. Längere Eingaben: Hinweis vor dem Senden, nichts geht verloren.
- Der Stil des Ordners gilt wie im Formular.

## T4 Erweiterungen

Dateien: neu `src/runtime/extensions/install.ts`, `src/runtime/plugins/index.ts`, `src/core/app/runtime.ts`, `src/client/web/hub.ts`, `src/client/web/index.ts`, `src/client/desktop/app.ts`, `src/client/desktop/index.ts`, `ui/Settings.tsx`, `package.json`, `bun.lock`. Tests: `test/extensions-install.test.ts`, `test/ui/extensions.test.tsx`, `test/ui/reload.test.ts`.

`createExtensionStore(home = join(homedir(), ".proletaria"))` → `{ inspect, install, remove, list }` (Typen in `server.ts`/`state.ts`; `list(): Promise<InstalledExtension[]>`).

- Eingabe: eine `.zip` (jszip, von dev- nach dependencies verschieben, gleiche Version), ein Ordner (viele Dateien mit Pfad) oder eine `SKILL.md`.
- Pfade: `\` → `/`; ablehnen bei absolut, Laufwerk, `:`, `..`, NUL, Windows-Gerätenamen (con, nul, com1 …), Punkt oder Leerzeichen am Ende, doppelten Pfaden ohne Groß/Klein. `.git/`, `__MACOSX/`, `.DS_Store` weglassen. Symlinks im ZIP ablehnen. Höchstens 2000 Dateien und 50 MB entpackt; beim Entpacken mitzählen und abbrechen, nicht der Angabe im ZIP glauben.
- Erkennen: genau ein Ordner mit `.claude-plugin/plugin.json` (oder oberstes `plugin.json`) → Plugin; mehrere → „Der Upload enthält mehrere Plugins. Lade eines davon einzeln hoch.“; sonst jeder Ordner mit `SKILL.md` → Skill; nichts → „Darin ist weder ein Plugin noch ein Skill.“
- Namen: `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`, kein Gerätename, sonst Fehler. Skill ohne `name` → Ordnername.
- Vorschau: `programs` nennt jeden Hook (`Hook <Ereignis>`) und MCP-Server (`MCP <Name>`) mit ganzem Befehl. Dafür den Upload in einen eigenen Ordner unter `<home>/uploads/<token>` schreiben und `loadPlugin` benutzen. `loadPlugin` folgt `hooks` und `mcpServers` aus dem Manifest per Pfad: Zeigen sie aus dem Plugin hinaus, ablehnen. Uploads verfallen nach 30 Minuten und beim nächsten `inspect`.
- Installieren nach `<home>/plugins/<name>` bzw. `<home>/skills/<name>`, erst vollständig daneben, dann umbenennen; scheitert es, bleibt der alte Stand. Ein vorhandener Ordner, der nicht in `<home>/installed.json` steht, wird nie ersetzt (Fehler). Gleichzeitige Aufrufe nacheinander.
- `installed.json`: `InstalledExtension[]`. Unlesbar → Fehler statt leer überschreiben. `remove` nur für Einträge daraus.
- Start: eigene Plugins mit `programs: false` laufen ohne Hooks und MCP. `createAppRuntime` wendet das nur auf `<home>/plugins` an, erkannt am Ordnernamen. Nicht verzeichnete Plugins verhalten sich wie bisher. Unlesbares Verzeichnis: alle Plugins dort ohne Programme.
- `UiHub.extensions` gibt den Store mit dem Hinweis „Wirkt nach dem nächsten Start.“ weiter; `info()` liefert `installed`.
- `FolderSwitch.extensions`: `install`/`remove` nur im Leerlauf und ohne laufenden Hintergrundbefehl (vorher prüfen), danach `reload()`. `reload()` öffnet denselben Ordner neu über `change`, öffnet danach dieselbe Sitzung wieder (auch wenn sie älter als 4 Stunden ist), sendet `sessions_changed`. Hinweis „… ist jetzt da.“ Scheitert das Neuladen, bleibt der alte Stand offen und der Hinweis sagt „Wirkt nach dem nächsten Start.“
- `desktop/index.ts`: `open` auf einen Ordner, den dieses Programm schon hält, benutzt dessen `Claim` weiter statt `AlreadyOpen`; `close` gibt ihn erst frei, wenn keine Laufzeit ihn mehr braucht. Als eigene kleine Funktion, damit sie testbar ist.
- `Settings`: im Abschnitt „Erweiterungen“ Knöpfe „ZIP oder SKILL.md hochladen“ und „Ordner hochladen“ (`webkitdirectory`), Vorschau (Name, Beschreibung, Anzahl Skills/Befehle/Agenten, Programme mit Befehl), bei Programmen ein nicht angekreuztes „Diese Programme starten dürfen“, Knöpfe „Installieren“/„Abbrechen“; Liste „Selbst hochgeladen“ mit „Entfernen“ und Rückfrage. Fehler als Text. Der Schlusssatz über `settings.json` wird angepasst.
- Endpunkte baut T2, siehe dort; gleiche Namen und Felder benutzen.

## Reihenfolge

T1 bis T4 gleichzeitig: Die Dateien überschneiden sich nur in `styles.css` und `hub.ts` (T3 eine Konstante, T4 `extensions`). Danach Prüfung durch einen anderen Blick, dann Durchklicken im Browser ohne Modell.

## Worauf die Prüfung besonders sieht

1. Löschen und Überschreiben außerhalb der vorgesehenen Ordner.
2. Programme eines Plugins starten ohne Häkchen, auch nach dem Neuladen.
3. Offener Chat geht beim Neuladen oder Projektwechsel verloren.
4. Text oder Anhänge verschwinden bei Ablehnung.
5. Zweites Fenster zeigt alte Stände.
