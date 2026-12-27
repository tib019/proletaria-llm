# Bedienung: Chatliste, Plus-Menü, Design-Prompt, Erweiterungen hochladen

Stand 27.12.2026, Branch `feat/bedienung` (von `feat/design`). Gewünscht von Tobi, Entwurf im Gespräch vorgestellt.

## Was gebaut wird

1. **Chatliste** nach Projekt und darunter nach Branch, einklappbar. Je Chat ein Menü: Umbenennen, Löschen (mit Rückfrage, endgültig).
   Ein Klick auf einen Chat aus einem anderen Projekt öffnet dieses Projekt. Der Git-Branch wird nie gewechselt.
2. **Plus-Menü** am Eingabefeld: Dateien oder Fotos (Strg+U), Ordner, GitHub-Issue, Slash-Befehle, Plugins, Berechtigungsmodus.
3. **Design-Prompt**: ein großes Feld auf der Startseite; Art und Titel werden aus dem Text abgeleitet. Das Formular bleibt als „Genauer festlegen“.
4. **Erweiterungen hochladen**: Plugin oder Skill als ZIP, Ordner oder SKILL.md. Vorschau vor dem Installieren, danach ohne Neustart da, wieder entfernbar.

## Festlegungen

- `SessionContext` bekommt `title?` und `branch?`. Der Branch wird bei jedem Auftrag aus `.git/HEAD` gelesen; alte Chats stehen unter „Ohne Branch“.
- Bekannte Projekte stehen in `~/.proletaria/app.json` (`projects`). Nur diese Ordner darf das Fenster öffnen oder darin Chats ändern. Fehlende Ordner erscheinen nicht.
- Angehängte Dateien landen in `<projekt>/.proletaria/anhaenge/`; der Agent bekommt den Pfad im Text. Ordner werden nur als Pfad genannt.
- GitHub-Issue: Eingefügt wird ein Verweis. Den Inhalt liest der Agent mit dem Werkzeug `github`, das ihn als Daten kennzeichnet.
- Hochgeladenes liegt in `~/.proletaria/plugins` und `~/.proletaria/skills`, verzeichnet in `~/.proletaria/installed.json`. Entfernen lässt sich nur, was dort steht; Vorhandenes, das nicht dort steht, wird nie überschrieben.
- Hooks und MCP-Server eines hochgeladenen Plugins starten nur, wenn der Nutzer das bei der Installation ausdrücklich ankreuzt.
- Pfade aus ZIP und Ordner dürfen den Zielordner nicht verlassen. Grenzen: 2000 Dateien, 50 MB entpackt.

## Nicht dabei

Alte Nachrichten ändern, Branch-Wechsel per Klick, Plugins aus dem Netz laden.

## Prüfung

Tests mit Stub-Anbieter, Typprüfung, Durchklicken im Browser ohne Modell. Alles mit lokalem Modell braucht die GPU und läuft erst nach Tobis Ja und Absprache mit der Session „Trench Milsim Plan Umsetzung“.
