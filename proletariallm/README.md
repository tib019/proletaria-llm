# ProletariaLLM

`ProletariaLLM` ist eine lokale, provider-unabhaengige Agenten-Runtime fuer:

- Code-Arbeit
- Dateiarbeit
- Shell-Automation
- Browser-Bedienung
- Desktop-Bedienung
- kontrollierte autonome Arbeitsablaeufe

Dieses Repo ist der Neubau des `ProletariaLLM`-Kerns auf Basis der Planungs- und Migrationsdokumente im uebergeordneten Arbeitsordner.

## Status

Fruehe Aufbauphase.

Aktuell entsteht:

- neues Repo-Geruest
- gemeinsame Typ- und Vertragsbasis
- Agentenkern
- Tool Runtime
- Permission Layer
- Persistenz und Resume

## Kurzstart

```bash
bun install
bun run dev
```

## Provider

Standardmaessig laeuft `stub-local`.

Fuer einen echten OpenAI-kompatiblen Endpoint wie `Ollama` oder `DeepSeek`:

```bash
set PROLETARIA_PROVIDER=openai-compatible
set PROLETARIA_MODEL=hf.co/unsloth/Qwen3.8-27B-GGUF:UD-Q3_K_XL
set PROLETARIA_BASE_URL=http://localhost:11434/v1
set PROLETARIA_API_KEY=dummy
```

Danach kann `ProletariaLLM` direkt gegen lokale oder entfernte OpenAI-kompatible APIs laufen.

Direkter Probe-Check aus der CLI:

```bash
npx tsx src/main.ts --provider openai-compatible --model hf.co/unsloth/Qwen3.8-27B-GGUF:UD-Q3_K_XL --base-url http://localhost:11434/v1 --probe-provider
```
