@echo off
rem Startet ProletariaLLM im aktuellen Ordner. Ollama wird bei Bedarf mitgestartet.
setlocal
rem Der aktuelle Ordner kann fremd sein: keine Programme, keine bunfig.toml und keine .env von dort
set NoDefaultCurrentDirectoryInExePath=1
curl -s -o nul --max-time 2 http://localhost:11434/api/version
if errorlevel 1 (
  echo Starte Ollama ...
  powershell -NoProfile -Command "Start-Process ollama -ArgumentList serve -WindowStyle Hidden"
  curl -s -o nul --retry 30 --retry-delay 1 --retry-connrefused http://localhost:11434/api/version
)
bun "--config=%~dp0..\bunfig.toml" --no-env-file run "%~dp0..\src\main.ts" %*
