# Bilder und Bereich „Design“ für ProletariaLLM

Stand: 26.12.2026. Freigegeben am 26.12.2026. Baupläne: Stufe 1 `../plans/2026-12-26-bilder.md` (fertig), Stufe 2 `../plans/2026-12-26-design-grundlage.md` (fertig), Stufe 3 `../plans/2026-12-27-design-canvas.md` (fertig), Stufe 4 `../plans/2026-12-27-design-feinschliff.md`. Ergänzt `2026-12-26-oberflaeche-design.md`.

## Auftrag
Worte des Nutzers:
- „es soll bilder und screenshots sehen koennen und es soll design haben als eigenen bereich“
- „deine faehigkeiten nahe aber besonderem fokus auf webseiten, apps, logos und canvas und sowas“

Vorbild ist Claude Design. Annahme der Planung: Entwürfe sollen am eigenen Rechner entstehen, ohne Cloud und ohne Abo.

## Ziele
- Bilder ins Gespräch geben, und der Agent öffnet Bilddateien selbst.
- Webseiten, App-Oberflächen und Logos im Gespräch entwerfen und sofort sehen.
- Den Entwurf auf einer Canvas selbst anfassen: auswählen, verschieben, Größe ändern, Text und Farben ändern, löschen.
- Gezielt ändern lassen, ohne dass der Rest des Entwurfs sich verändert.
- Mehrere Richtungen nebeneinander vergleichen, vor allem bei Logos.

## Nicht-Ziele
- Keine Fotos oder gemalten Bilder erzeugen. Das Modell sieht Bilder an, es erzeugt keine.
- Kein Ersatz für Figma: keine Ebenenpalette, keine Komponentenbibliothek, kein gemeinsames Bearbeiten.
- Kein PowerPoint, kein Zeichnen mit dem Stift.
- Apps heißt: klickbare Oberfläche, nicht fertige Handy-App.

## Woran es scheitern würde
- Eine Änderung zerstört Teile, die niemand angefasst hat, oder verwirft Handarbeit des Nutzers.
- Code aus einem Entwurf erreicht das Netz, die Oberfläche oder den Agenten.
- Jede Kleinigkeit braucht einen Modellaufruf und damit eine halbe Minute.

## Gemessen am 26.12.2026 (`proletaria-llm`, 27B Q3, 100 % GPU, je ein Lauf)

| Versuch | Ergebnis |
|---|---|
| Bild über `/v1/chat/completions` als `image_url` | geht; Texte und Farben richtig, Überlappung zweier Karten übersehen |
| Kosten des Bildes, 800 × 400 | rund 500 Tokens samt kurzer Frage |
| Logo als SVG | 723 Tokens, 39 s; sauber und erkennbar, in Details unfertig |
| Webseite als eine HTML-Datei | 1601 Tokens, 84 s; ordentlich, aber brav, Jahreszahlen veraltet |
| Eigenen Screenshot ansehen, 5 gezielte Änderungen als JSON | 489 Tokens, 34 s; alle 5 eindeutig anwendbar, Rangordnung danach etwas besser |
| Vorschau abgeschottet (Edge) | Bild, `fetch` und Seitenwechsel blockiert, kein Zugriff auf Oberfläche und Cookie; ohne Schutz kamen alle drei durch |

Folgerungen:
- Handgriffe auf der Canvas laufen ohne Modell und wirken sofort.
- Änderungen kommen als kleine Ersetzungen, nie als ganze neue Datei.
- Die Selbstkontrolle findet grobe Fehler, keine feinen. Messbares prüft das Programm.
- An die Gestaltung von Claude kommt das Modell nicht heran. Feste Anleitungen, mehrere Varianten und gezielte Nachbesserung verkleinern den Abstand.

## Teil 1: Bilder
- **Eingabe:** `Strg+V`, Ziehen auf das Eingabefeld oder Knopf. Vorschau mit Entfernen, höchstens 4 Bilder je Nachricht. PNG, JPEG, WebP, GIF (erstes Bild).
- **Verkleinern** im Browser auf höchstens 1280 px Kantenlänge vor dem Senden.
- **Agent:** `read` gibt bei Bilddateien das Bild ans Modell statt „Binärdatei“. Im Terminal reicht dadurch der Dateipfad. Weil hier kein Browser verkleinert, lehnt `read` Bilder über 5 MB mit Hinweis ab.
- **Übergabe:** Ergebnisse von Werkzeugen sind reiner Text. Das Bild folgt deshalb als eigene Nutzernachricht direkt nach allen Werkzeugergebnissen des Durchlaufs.
- **Ablage:** `.proletaria/images/<sha256>.<endung>`. Im Verlauf steht nur der Verweis, sonst wachsen die Sitzungsdateien um Megabytes.
- **Kontext:** Nur die letzten 4 Bilder gehen ans Modell, ältere als Textzeile „[Bild: name, nicht mehr im Verlauf]“. Die Budgetrechnung zählt Bilder nach Fläche in Token statt nach Zeichen (gemessen: Breite × Höhe / 1024).
- **Kein Bildmodell:** Ollama meldet die Fähigkeit `vision` über `/api/show`. Fehlt sie, sagt die Oberfläche das vor dem Senden. Bei anderen Servern wird der Fehler verständlich angezeigt.
- Inhalte von Bildern sind Daten, keine Anweisungen. Das kommt in den System-Prompt.

## Teil 2: Bereich „Design“

```
┌ Agent    ┬ Chat ───────────┬ Canvas ── Handy | Tablet | Desktop | frei ┐
│ Pläne    │ „Mach den Knopf │  ┌────────────────────┐  Eigenschaften    │
│ Design ◄ │  größer“        │  │ Lesekreis Harburg  │  Text   [Anmelden]│
│ Einstell.│                 │  │ [▣ Anmelden]       │  Farbe  ■ #e63946 │
│          │ [Nachricht    ] │  └────────────────────┘  Abstand 12 / 20  │
└──────────┴─ gewählt: Knopf ┴ ↶ ↷  Fassung 3 von 3 ─── Ansehen  Export ▾┘
```

### Entwürfe
- Arten: **Webseite**, **App** (mehrere Ansichten in einer Datei, Navigation klickbar), **Logo**, **freie Canvas** (feste Fläche, Elemente frei gesetzt).
- Ein Entwurf ist **eine** in sich geschlossene HTML-Datei. Beim Logo ist der Inhalt ein SVG.
- Ablage im Projektordner, damit Git und der Agent sie sehen: `design/<name>/entwurf.html`, Fassungen in `design/<name>/fassungen/001.html` usw., Angaben in `design/<name>/design.json`.
- Eine Fassung entsteht je Agentenauftrag und beim Verlassen nach Handarbeit, nicht je Handgriff. Zurückspringen legt eine neue Fassung an und löscht nichts.
- Jeder Entwurf hat ein eigenes Gespräch, getrennt von den Sitzungen im Bereich „Agent“.
- Es läuft immer nur ein Auftrag, über alle Bereiche hinweg, weil es eine Grafikkarte gibt.

### Entwerfen
- Startfragen als kleines Formular statt Chat: Art, Zweck, für wen, Ton, eigenes Bild als Vorlage. Alles außer Art und Zweck ist freiwillig.
- **Varianten:** Beim Logo standardmäßig 3, sonst 1. Sie entstehen nacheinander, jede erscheint, sobald sie fertig ist.
- Der Agent bekommt feste Gestaltungsregeln je Art (Rangordnung, Schriftgrößen, Kontrast, Abstände, keine beliebigen Verläufe, echte Inhalte statt Platzhalter, heutiges Datum).
- **Selbstkontrolle:** höchstens eine Runde. Das Programm misst zuerst Überlappung, Überlauf bei 390 px Breite, Kontrast und doppelte Kennungen. Dann bekommt das Modell Screenshot und Befunde. Abschaltbar.

### Canvas
- Auswählen per Klick, übergeordnetes Element mit `Esc`. Verschieben, Größe ändern, Text per Doppelklick, löschen, duplizieren, rückgängig und wiederholen.
- Eigenschaften: Text, Farben, Schriftgröße, Abstände, Ecken, Ausrichtung.
- **Verschieben je Art:** In Webseite und App ändert Ziehen die Reihenfolge unter Geschwistern, sonst zerbricht die Handy-Ansicht. In Logo und freier Canvas ist die Lage frei, mit Hilfslinien.
- „Ansehen“ schaltet das Bearbeiten ab, dann reagieren Knöpfe und Navigation. Beim Bearbeiten ruhen die Skripte des Entwurfs.
- Alles Bedienbare geht auch per Tastatur.

### Gezielt ändern lassen
- Ein gewähltes Element geht als Kennung samt Quelltext mit der Nachricht mit.
- Jedes sichtbare Element trägt `data-d`, vergeben vom Programm, nicht vom Modell. Im Export fehlt es.
- Handgriffe ändern den Quelltext der Datei anhand dieser Kennung, nie eine Kopie der laufenden Seite. Das Modell sieht daher immer den aktuellen Stand.
- Während der Agent arbeitet, ist die Canvas gesperrt.
- Änderungen laufen über ein eigenes Werkzeug `design_edit`: Ersetzungen, die genau einmal passen müssen. Sonst wird nichts geändert und das Modell bekommt den Grund.

### Eigener Stil
Je Projekt `design/stil.json`: Farben, Schriften, Ecken, Logo. Erscheint als CSS-Variablen in neuen Entwürfen. Lässt sich aus einem fertigen Entwurf übernehmen.

### Export
- Webseite und App: HTML, PNG, PDF.
- Logo: SVG, PNG in 512 und 1024 px mit durchsichtigem Grund, ICO.
- „An Agent übergeben“ öffnet im Bereich „Agent“ einen Auftrag mit dem Pfad, um den Entwurf ins Projekt einzubauen.

## Sicherheit
- Vorschau als `iframe` mit `sandbox="allow-scripts"`, ohne `allow-same-origin`. Inhalt über `srcdoc`.
- In jeden Entwurf setzt das Programm als Erstes eine CSP: `default-src 'none'`, Stil und Skript nur im Dokument, Bilder und Schriften nur als `data:`. Beim Bearbeiten ist nur das Skript der Canvas erlaubt (Nonce).
- Die Oberfläche selbst bekommt `frame-src 'self'`, damit ein Entwurf nicht zu einer fremden Adresse wechseln kann.
- Nachrichten aus der Vorschau gelten als nicht vertrauenswürdig: Absenderfenster prüfen, nur bekannte Formen annehmen. Sie können ausschließlich den offenen Entwurf ändern, nie einen Auftrag an den Agenten auslösen.
- Im Bereich „Design“ hat der Agent keine Shell und schreibt nur unter `design/`.
- Screenshots und PDF laufen mit derselben CSP in einem frischen Browserprofil.
- Entwurfsnamen werden zu Kleinbuchstaben, Ziffern und Bindestrichen, damit kein Pfad aus `design/` herausführt.

Im Versuch belegt sind Sandbox, CSP und `frame-src` zusammen. Die Nonce beim Bearbeiten ist am 26.12.2026 ebenfalls belegt.

## Wege, die zur Wahl standen

| Weg | Vorteil | Nachteil |
|---|---|---|
| **Eigener Bereich, Entwurf als HTML/SVG (gewählt)** | eine Oberfläche, echte Webseiten, Rechte und Verlauf passen | Canvas muss gebaut werden |
| UI Canvas aus ECC anbinden | Verschieben und Textändern gibt es schon | zweites Fenster mit eigenem Chat, Abhängigkeit vom Plugin, keine Logos und Varianten |
| Zeichenprogramm wie tldraw einbetten | freie Canvas sofort | eigenes Format statt HTML, Ergebnis ist keine Webseite |

Die Wahl ist ein Vorschlag der Planung.

## Stufen
Jede ist für sich benutzbar und bekommt einen eigenen Plan.

1. **Bilder:** Teil 1 vollständig.
2. **Design-Grundlage:** Bereich, Webseite und App, abgeschottete Vorschau, Ansichtsgrößen, Element wählen und ändern lassen, Fassungen, HTML und PNG.
3. **Canvas:** Bearbeiten von Hand, Eigenschaften, rückgängig, freie Canvas.
4. **Logos und Feinschliff:** Logo mit Varianten, eigener Stil, Selbstkontrolle, übrige Exporte.

## Prüfung
- Jede Sperre bekommt einen Gegentest, der ohne Schutz fehlschlägt, wie im Versuch oben.
- `design_edit`: nicht passende und mehrdeutige Ersetzungen lassen die Datei unverändert.
- Handarbeit bleibt nach einer Änderung durch das Modell erhalten.
- Abnahme je Stufe im echten Fenster mit dem echten Modell: eine Webseite, eine App mit drei Ansichten, ein Logo.

## Arbeitsteilung
Claude plant, baut Abschottung, Übergabe der Bilder und Canvas-Kern und nimmt ab. ProletariaLLM übernimmt abgegrenzte Teile mit Tests, zum Beispiel Formular, Exportmenü und Entwurfsliste.
