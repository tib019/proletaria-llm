# ADR-011: Ein Prozess je Auftrag, gewechselt wird zwischen Aufträgen
**Status:** vorgeschlagen · 2026-12-28 · gilt mit der Freigabe von `docs/superpowers/plans/2026-12-28-firma-betrieb.md`

## Kontext
- Umgebungswerte eines Projekts landen in `process.env` und gelten damit für das ganze Programm. Zwei Projekte würden sich vermischen.
- Ollama rechnet für Qwen 3.8 nur eine Anfrage zugleich. Jeder Wechsel zwischen Verläufen liest den langen Kontext neu ein.
- Der Umsetzer arbeitet in einem Worktree und kann dort auch Projekteinstellungen, Hooks und MCP-Server ändern.

## Entscheidung
1. **Ein Prozess je Auftrag,** auch bei einem Platz. Das Programm startet sich selbst mit `--firma-auftrag <datei>`. Heraus kommt eine Zeile JSON je Ereignis, hinein nur `stop`. Endet das Programm, schließt sich die Eingabe, und der Auftrag hält an.
2. **Saubere Umgebung:** Der Prozess bekommt die Umgebung vom Programmstart, nicht die des offenen Projekts, und startet im Benutzerordner.
3. **Einstellungen und Vertrauen kommen vom Projekt, nie aus dem Workspace.** Was der Agent dort ändert, gilt erst nach der Abnahme, und dann fragt das Programm erneut nach Vertrauen.
4. **Derselbe Ablauf wie im Plan-Modus:** Ein Auftrag ist ein Plan mit einer Aufgabe. Der Text steht darin als Zitat und kann weder Befehle noch Dateilisten einschleusen.
5. **Gewechselt wird zwischen Aufträgen.** Solange der Chat arbeitet, beginnt keiner. Schreibt Tobi während eines Auftrags, wechseln sich die Anfragen ab; der Chat unterbricht den Auftrag nicht.
6. **Keine MCP-Server im Auftrag.** Umsetzer und Prüfer haben nur Dateiwerkzeuge, MCP-Server kosteten nur Startzeit.

## Folgen
- Einrichtungs- und Prüfbefehle laufen mit Tobis Rechten. Prüfungen führen auch Code aus, den der Agent geschrieben hat. Das ist im Plan-Modus heute genauso; ein Worktree ist keine Sandbox.
- Zwei Plätze (Stufe 3) brauchen nur `slots = 2`, einen Modellserver, der das kann, und einen Test mit zwei Prozessen zugleich.
