"""
chat.py – Interaktiver Chat mit ProletariaLLM
================================================
Spricht mit dem Modellserver im OpenAI-Format, standardmäßig Qwen4 über llama-server.

Voraussetzungen:
  1. Der Modellserver läuft (ProletariaLLM startet ihn, siehe proletariallm/README.md)
  2. pip install -r requirements_inference.txt

Nutzung:
  python chat.py                    # normaler Chat
  python chat.py --rag              # mit ChromaDB RAG-Kontext
  python chat.py --url http://localhost:11434/v1 --model <name>   # anderer Server
"""

import sys
import argparse
import requests
import json
from pathlib import Path

# Optional: RAG-Support
try:
    from rag.retriever import CorpusRetriever
    HAS_RAG = True
except ImportError:
    HAS_RAG = False

DEFAULT_URL   = 'http://localhost:8090/v1'
DEFAULT_MODEL = 'qwen4'

SYSTEM_PROMPT = """Du bist ProletariaLLM, ein lokaler Assistent für Programmieren, Dateien und \
Wissensarbeit. Antworte auf Deutsch, präzise und sachlich. Sag offen, wenn du etwas nicht weißt, \
und nenne Quellen, wenn möglich."""

ALPACA_TEMPLATE = """### Instruction:
{instruction}

### Input:
{input}

### Response:"""

ALPACA_NO_INPUT = """### Instruction:
{instruction}

### Response:"""


def list_models(url: str) -> 'list | None':
    """Modelle des Servers, None ohne Antwort."""
    try:
        r = requests.get(f'{url}/models', timeout=5)
        r.raise_for_status()
        return [m['id'] for m in r.json().get('data', [])]
    except Exception:
        return None


def chat_stream(url: str, model: str, messages: list) -> str:
    """Streamt eine Antwort des Modellservers."""
    payload = {'model': model, 'messages': messages, 'stream': True, 'max_tokens': 1024, 'reasoning_effort': 'none'}
    response_text = ''
    try:
        with requests.post(f'{url}/chat/completions', json=payload, stream=True, timeout=120) as resp:
            resp.raise_for_status()
            for line in resp.iter_lines():
                if not line.startswith(b'data: ') or line == b'data: [DONE]':
                    continue
                choices = json.loads(line[6:]).get('choices')
                token = (choices[0]['delta'].get('content') if choices else None) or ''
                print(token, end='', flush=True)
                response_text += token
    except Exception as e:
        print(f'\n[Fehler: {e}]')
    print()
    return response_text


def format_with_rag(user_input: str, retriever) -> str:
    """Ergänzt Benutzerfrage mit RAG-Kontext."""
    context_docs = retriever.retrieve(user_input, k=3)
    if not context_docs:
        return user_input
    context = '\n\n'.join([f'[{d["source"]}]: {d["text"][:400]}' for d in context_docs])
    return (
        f'{user_input}\n\n'
        f'Relevanter Kontext aus dem Korpus:\n{context}'
    )


def main():
    parser = argparse.ArgumentParser(description='ProletariaLLM Chat')
    parser.add_argument('--model', default=DEFAULT_MODEL,
                        help=f'Modellname (Standard: {DEFAULT_MODEL})')
    parser.add_argument('--url', default=DEFAULT_URL,
                        help=f'Basis-URL im OpenAI-Format (Standard: {DEFAULT_URL})')
    parser.add_argument('--rag', action='store_true',
                        help='ChromaDB RAG-Kontext aktivieren')
    parser.add_argument('--no-system', action='store_true',
                        help='System-Prompt deaktivieren')
    args = parser.parse_args()

    available = list_models(args.url)
    if available is None:
        print(f'FEHLER: Kein Modellserver unter {args.url}.')
        sys.exit(1)
    model = args.model
    if model not in available and f'{model}:latest' not in available:
        print(f'FEHLER: Modell "{model}" nicht gefunden. Verfügbar: {available}')
        sys.exit(1)

    # RAG initialisieren
    retriever = None
    if args.rag:
        if not HAS_RAG:
            print('RAG nicht verfügbar. Installiere: pip install chromadb sentence-transformers')
        else:
            try:
                retriever = CorpusRetriever()
                print(f'RAG aktiv: {retriever.count()} Dokumente im Index')
            except Exception as e:
                print(f'RAG-Fehler: {e}')

    # Chat-Session
    print()
    print('╔══════════════════════════════════════════════╗')
    print('║             ProletariaLLM – Chat             ║')
    print('╚══════════════════════════════════════════════╝')
    print(f'  Modell: {model}{"  [RAG aktiv]" if retriever else ""}')
    print('  Beenden mit: exit, quit oder Ctrl+C')
    print()

    history = []
    if not args.no_system:
        history.append({'role': 'system', 'content': SYSTEM_PROMPT})

    try:
        while True:
            user_input = input('\nDu: ').strip()
            if not user_input:
                continue
            if user_input.lower() in ('exit', 'quit', 'bye', ':q'):
                print('\nTschüss.')
                break

            # Sonderbefehle
            if user_input == '/clear':
                history = []
                if not args.no_system:
                    history.append({'role': 'system', 'content': SYSTEM_PROMPT})
                print('[Geschichte gelöscht]')
                continue
            if user_input == '/history':
                for msg in history:
                    if msg['role'] != 'system':
                        print(f"  [{msg['role']}]: {msg['content'][:80]}...")
                continue

            # RAG-Kontext einbauen
            augmented = format_with_rag(user_input, retriever) if retriever else user_input
            history.append({'role': 'user', 'content': augmented})

            print(f'\nProletariaLLM: ', end='', flush=True)
            response = chat_stream(args.url, model, history)

            if response:
                history.append({'role': 'assistant', 'content': response})
            else:
                history.pop()

    except KeyboardInterrupt:
        print('\n\nUnterbrochen.')


if __name__ == '__main__':
    main()
