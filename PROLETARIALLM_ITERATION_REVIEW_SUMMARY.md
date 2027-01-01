# ProletariaLLM Iteration Review Summary

## 1. Zweck

Dieses Dokument fasst den bisherigen Bauzustand von `ProletariaLLM` zusammen.

Es beantwortet:

- was in `Cluster A` real geschafft wurde
- was technisch bereits belastbar ist
- wo die noch offenen Engpaesse liegen
- welche Software fuer den naechsten echten lokalen Modellpfad gebraucht wird
- was als naechstes in `Cluster B` passieren soll

## 2. Kurzfazit

`Cluster A` ist als frueher Kernbeweis gelungen.

Der Neubau ist nicht mehr nur Planung, sondern eine reale lokale Runtime mit:

- Repo-Geruest
- gemeinsamem Typ- und Vertragsfundament
- Agent Core
- Tool Runtime
- Permission Layer
- Persistenz und Resume
- einfachem CLI-/REPL-Einstieg
- erstem echten Provider-Layer

Der wichtigste strategische Gewinn:

`ProletariaLLM` ist jetzt kein bloesses Architekturpapier mehr, sondern eine echte, startbare Agenten-Runtime.

## 3. Was konkret gebaut wurde

## 3.1 Repo- und Buildfundament

Im neuen Repo [proletariallm](C:/Users/Tobi1/Documents/Codex/2026-04-25-ich-hab-was-richtig-cooles-vor-2/proletariallm) stehen jetzt:

- [package.json](C:/Users/Tobi1/Documents/Codex/2026-04-25-ich-hab-was-richtig-cooles-vor-2/proletariallm/package.json)
- [tsconfig.json](C:/Users/Tobi1/Documents/Codex/2026-04-25-ich-hab-was-richtig-cooles-vor-2/proletariallm/tsconfig.json)
- [bunfig.toml](C:/Users/Tobi1/Documents/Codex/2026-04-25-ich-hab-was-richtig-cooles-vor-2/proletariallm/bunfig.toml)
- [README.md](C:/Users/Tobi1/Documents/Codex/2026-04-25-ich-hab-was-richtig-cooles-vor-2/proletariallm/README.md)

Auch ohne `bun` ist das Repo lokal benutzbar, weil `tsx` als Node-basierter Startweg eingerichtet wurde.

## 3.2 Shared Contracts und State

Die neue interne Sprache des Systems steht:

- `shared/types`
- `runtime/tools/contracts`
- `provider/core/contracts`
- `state/app`
- `state/session`

Das ist wichtig, weil damit Provider, Tooling und Sessionzustand nicht mehr lose oder implizit gekoppelt sind.

## 3.3 Agent Core

Der reduzierte Agentenpfad wurde aufgebaut:

- `QueryEngine`
- `queryLoop`
- Kontextfenster
- Tool-Roundtrip

Der Kern kann jetzt:

- Nutzereingaben in die Session schreiben
- Provider ansprechen
- Tool-Calls entgegennehmen
- Tools ausfuehren
- Tool-Ergebnisse wieder in den naechsten Provider-Pass geben

Das ist der erste echte Claude-Code-artige Grundloop.

## 3.4 Tool Runtime

Der Kern verfuegt aktuell ueber:

- `search_files`
- `read_file`
- `shell`

Die Registry ist vorhanden und die Toolausfuehrung laeuft ueber ein gemeinsames Resultatmodell.

## 3.5 Permissions

Es gibt jetzt eine erste regelbasierte Permission-Schicht.

Der aktuelle Stand:

- `read_file` und `search_files` standardmaessig erlaubt
- `shell` standardmaessig auf `ask`
- `ask` wird derzeit kontrolliert als Blockierung behandelt, bis der echte Freigabepfad gebaut ist

Das ist noch nicht die Endform, aber es ist bereits eine richtige Architekturgrenze.

## 3.6 Persistenz und Resume

Sessions und App-Zustand werden lokal unter `.proletaria` gespeichert.

Relevant:

- Resume funktioniert
- alte Sessions werden wieder aufgenommen
- Session- und App-State werden checkpointed

## 3.7 Client Surface

Es gibt jetzt:

- `--help`
- `--once --prompt "..."`
- einen einfachen REPL-Modus
- `--probe-provider`

Das System ist damit nicht mehr nur ein Boot-Test, sondern ein benutzbarer frueher Arbeitskern.

## 3.8 Provider Layer

Der Provider-Kern ist jetzt zweigleisig:

- `stub-local`
- `openai-compatible`

Das ist der erste echte Bruch mit harter Einzelanbieterbindung.

## 4. Was verifiziert wurde

Wiederholt erfolgreich geprueft:

- `npx tsc --noEmit`
- `npx tsx src/main.ts --help`
- `npx tsx src/main.ts --once --prompt "..."`
- `npx tsx src/main.ts --probe-provider`

Zusaetzlich verifiziert:

- Sessionpersistenz
- Resume
- App-State-Migration auf neues Configschema
- Provider-Override per CLI

## 5. Offene technische Hauptprobleme

## 5.1 Noch kein echter lokaler Modellserver

`openai-compatible` ist architektonisch bereit, aber lokal derzeit noch nicht praktisch nutzbar, weil auf diesem System:

- `ollama` nicht installiert ist
- der Probe-Check gegen `http://localhost:11434/v1` aktuell mit `fetch failed` endet

## 5.2 Toolbreite noch schmal

Es fehlen fuer echte Arbeitsparitaet noch mindestens:

- `write_file`
- `edit_file`
- `glob`
- `git`-Grundtools
- robustere Shell-/PowerShell-Trennung

## 5.3 Permission-Interaktion noch unvollstaendig

`ask` blockiert im Moment nur.

Es gibt noch keinen echten Nutzerfreigabe-Pfad innerhalb der CLI-/REPL-Oberflaeche.

## 5.4 Session-Hygiene ist besser, aber noch nicht fertig

Die alten A3-Demospuren wurden rausgedraengt, aber der Kontext ist noch nicht wirklich elegant kompakt.

Es fehlt noch:

- bessere Summary-Bildung
- klarere Trennung zwischen sichtbarer Session und Modellkontext
- gezielteres Abschneiden langer Tooloutputs

## 5.5 Stub-Provider ist weiterhin nur Brueckenmaterial

Er ist nuetzlich fuer Architekturtests, aber kein echter Qualitaetsbeweis.

Die reale Qualitaetsfrage beginnt erst mit:

- `Ollama`
- `DeepSeek`
- spaeter weiteren kompatiblen Endpoints

## 6. Software, die fuer den naechsten echten lokalen Modellpfad gebraucht wird

## 6.1 Pflicht fuer den lokalen Ollama-Pfad

- `Ollama`
  Grund: lokaler OpenAI-kompatibler Modellserver

- mindestens ein lokales Coding-Modell
  Empfehlung fuer deinen Rechner:
  `qwen2.5-coder:7b`

## 6.2 Sinnvoll fuer spaetere Realitaetschecks

- `Git`
  Falls nicht schon vorhanden oder sauber im Pfad

- `bun`
  Nicht zwingend mehr blockierend, aber sinnvoll als zusaetzlicher Runtime-/DX-Pfad

- spaeter Browser-Automation-Layer
  Wahrscheinlich:
  `Playwright` oder ein vergleichbarer Browseroperator

- spaeter Desktop-Automation-Layer fuer Windows
  Noch offen, aber wir werden fuer `Cluster D` einen echten Windows-Operator brauchen

## 6.3 Fuer den Remote-/Hybridpfad

- API-Zugang zu `DeepSeek` oder anderem OpenAI-kompatiblen Endpoint
  Nicht zwingend jetzt, aber spaeter sehr sinnvoll fuer schwere Aufgaben

## 7. Empfohlene Installationsreihenfolge

1. `Ollama`
2. Modellpull fuer `qwen2.5-coder:7b`
3. Probe-Check gegen `http://localhost:11434/v1`
4. erster echter `--once`-Lauf mit `openai-compatible`
5. erst danach tiefer an Tool-Qualitaet und Prompting drehen

## 8. Iterationsurteil

Die bisherige Iteration ist erfolgreich.

Nicht weil schon alles da ist, sondern weil die schwierigste Schwelle genommen wurde:

Wir haben den Uebergang von Vision und Migrationsplanung zu einem real startbaren Kern geschafft.

Das Projekt ist damit jetzt in einer anderen Kategorie:

- vorher: grosse Planung mit wachsendem Geruest
- jetzt: echte Runtime, die weiter gehaertet werden kann

## 9. Naechste Konsequenz

Der sinnvollste weitere Bauabschnitt ist jetzt `Cluster B`.

Denn der Kern kann bereits genug, um die Providerfrage nicht mehr theoretisch, sondern praktisch weiterzubauen.
