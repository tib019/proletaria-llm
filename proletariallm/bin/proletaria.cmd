@echo off
rem Startet ProletariaLLM im aktuellen Ordner. Den Modellserver startet das Programm bei Bedarf selbst.
setlocal
rem Der aktuelle Ordner kann fremd sein: keine Programme, keine bunfig.toml und keine .env von dort
set NoDefaultCurrentDirectoryInExePath=1
bun "--config=%~dp0..\bunfig.toml" --no-env-file run "%~dp0..\src\main.ts" %*
