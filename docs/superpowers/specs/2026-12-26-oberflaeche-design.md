# Oberfläche für ProletariaLLM und anti-ki

Stand: 26.12.2026. Aufbau und Reihenfolge sind mit Tobias abgestimmt. Mit „Festlegung“ markierte Punkte sind Vorschläge der Planung.

Ersetzt zwei ältere Festlegungen: „Keine GUI in Phase 1–3“ (`docs/assistant/CONTEXT.md`) und den Ausschluss des Web-Frontends (`docs/project/SCOPE.md`).

## Wozu
Eine gemeinsame grafische Oberfläche statt des Terminals: modern, minimalistisch, elegant, trotzdem übersichtlich und vollständig. Annahme der Planung: für den täglichen Gebrauch und zum Vorzeigen.

## Ziele
- Alles, was heute im Terminal geht, geht auch in der Oberfläche.
- Man sieht jederzeit, was der Agent tut, und kann ihn anhalten.
- Heikle Befehle werden sichtbar bestätigt.
- anti-ki ist ein Bereich derselben Oberfläche, kein zweites Programm.

## Nicht-Ziele
- Kein Zugriff aus dem Netz, keine Benutzerkonten, keine Cloud.
- Kein eingebauter Code-Editor.
- Das Terminal wird nicht ersetzt, `proletaria` ohne `--ui` bleibt wie bisher.

## Woran es scheitern würde
- Die Oberfläche lockert die Schutzregeln oder ist für andere Webseiten erreichbar.
- Ein Neuladen der Seite verliert einen laufenden Auftrag oder eine offene Rückfrage.
- Sie sieht aus wie ein Terminal im Browser.

## Bereiche
1. **Agent:** Chat. Arbeitsschritte sind eine Zeile hoch und klappen auf Klick auf. Rückfragen erscheinen als Karte. Rechts stehen Änderungen (vorher/nachher), Aufgabenliste und Kontextfüllung.
2. **Pläne:** Plan-Datei wählen, Aufgaben sehen, starten. Je Aufgabe: Umsetzer, Prüfungen, Prüfer, Commit, Dauer.
3. **Analyse (anti-ki):** Text prüfen, Narrative durchsuchen, Netzwerk als Graph, Cluster, Quellen.
4. **Einstellungen:** Modell, Rechte-Modus, Denken an/aus, Skills, Subagenten, Plugins, MCP, Hooks, Werkzeuge.

Links stehen die Bereiche und die Sitzungen des Ordners, `Strg+K` öffnet die Suche über Befehle, Skills und Sitzungen.

## Aussehen (Festlegung)
- Schrift: Systemschrift, 15 px, Code in Cascadia Code oder Consolas.
- Eine Akzentfarbe (gedämpftes Rot), sonst Grautöne. Farbe nur mit Bedeutung.
- Trennung durch Abstand und feine Linien, keine Schatten außer bei Karten über dem Inhalt.
- Hell und dunkel nach Systemeinstellung.
- Unter 1100 px verschwindet die rechte Spalte hinter einem Knopf, unter 720 px auch die linke.
- Tastatur: alles erreichbar, sichtbarer Fokus. `prefers-reduced-motion` wird beachtet.

## Technik (Festlegung)
- React, ausgeliefert vom eingebauten Webserver von Bun. Kein weiteres Build-Werkzeug. Neue Pakete: `react`, `react-dom` und deren Typen.
- `proletaria --ui` startet den Server im aktuellen Ordner und öffnet den Browser. Port 4747, sonst der nächste freie.
- **Ein Zustand, eine Funktion:** Server und Browser wenden dieselbe Funktion auf dieselben Ereignisse an. Beim Verbinden schickt der Server den ganzen Stand. Deshalb übersteht ein laufender Auftrag das Neuladen, und zwei Fenster zeigen dasselbe.
- **Ein Ordner je Fenster.** Für ein anderes Projekt dort `proletaria --ui` starten.

## Sicherheit
- Nur auf `127.0.0.1`. Dazu ein zufälliger Schlüssel je Start, der als Cookie gesetzt wird (HttpOnly, SameSite=Strict).
- Host und Herkunft werden geprüft, damit keine fremde Webseite den Agenten steuern kann.
- Was das Modell schreibt, wird nie als HTML ausgeführt.
- Guard-Rückfragen bieten kein „immer erlauben“, wie im Terminal.

## Befunde aus dem Bestand
- Der Agent meldet Text, Denken, Hinweise und Werkzeuge bereits über `AgentEventSink`. Rückfragen laufen über `askPermission` und `askUser`.
- **Abbrechen gibt es noch nicht.** Das muss zuerst in den Agenten: Modellanfrage, Shell-Befehl und Subagenten müssen auf einen Stopp reagieren.
- Der Plan-Modus meldet seinen Fortschritt nur als Text. Für Stufe 2 braucht er eigene Ereignisse.
- anti-ki hat eine HTTP-API, aber ohne Narrativliste und Quellen. Die Narrativliste gibt es bisher nur als MCP-Werkzeug. Beides kommt in Stufe 3 in die API. Die Oberfläche selbst nutzt die vorhandene MCP-Verbindung: Sie ist schon eingerichtet und braucht weder Port noch weiteren Schlüssel.

## Wege, die zur Wahl standen
| Weg | Vorteil | Nachteil |
|---|---|---|
| **Web-Oberfläche aus ProletariaLLM selbst (gewählt)** | ein Programm, direkter Zugriff auf alle Ereignisse, vorzeigbar im Browser | braucht Zugriffsschutz |
| Eigenständige Windows-App (Tauri/Electron) | eigenes Fenster und Symbol | zweites Projekt, viel Gewicht; später als Hülle nachrüstbar |
| Fertige Oberfläche wie Open WebUI | sofort da | kennt Werkzeuge, Rückfragen und Pläne nicht, nichts Eigenes |

## Stufen
1. **Agent und Einstellungen**, eigenständig benutzbar: `docs/superpowers/plans/2026-12-26-oberflaeche-stufe-1.md`
2. **Pläne**
3. **Analyse (anti-ki)**

Stufe 2 und 3 bekommen je einen eigenen Plan, sobald die vorige Stufe abgenommen ist.
