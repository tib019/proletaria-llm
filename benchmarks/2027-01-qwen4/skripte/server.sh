# server.sh 27b|qwen4 : startet den Modellserver so, wie er in auftraege.sh gemessen wurde, auf Port 8099.
# Umgebung: MODELL_27B, MODELL_QWEN4, BILDMODUL_QWEN4 (GGUF-Dateien)
L="$LOCALAPPDATA\\Programs\\Ollama\\lib\\ollama"; export PATH="$(cygpath "$L"):$(cygpath "$L")/vulkan:$PATH" GGML_BACKEND_PATH="$L\\vulkan\\ggml-vulkan.dll"
case $1 in
  qwen4) set -- --model "$MODELL_QWEN4" --mmproj "$BILDMODUL_QWEN4" -c 131072 --n-cpu-moe 20 --load-mode dio --lazy-mode on -ot per_layer_token_embd=CPU -b 2048 -ub 2048 --cache-ram 2048 --temp 0.7 --top-p 0.8 --top-k 20 --min-p 0 ;;
  27b) set -- --model "$MODELL_27B" -c 65536 -b 512 -ub 512 --temp 0.7 --top-p 0.9 ;;
  *) echo "server.sh 27b|qwen4"; exit 2 ;;
esac
exec "$(cygpath "$L")/llama-server.exe" --host 127.0.0.1 --port 8099 --no-webui --offline -np 2 -ngl 99 -fa on -ctk q8_0 -ctv q8_0 --jinja --spec-type draft-mtp --spec-draft-n-max 3 "$@"
