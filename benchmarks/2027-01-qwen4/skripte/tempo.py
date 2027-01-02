"""tempo.py NAME 27b|qwen4 PLÄTZE ZEICHEN [Server-Schalter]: startet llama-server, misst mehrfach, hängt eine Zeile an ergebnis.jsonl.
Umgebung: MODELL_27B und MODELL_QWEN4 (GGUF-Dateien), SOLO und RUNDEN (Wiederholungen allein und zusammen)."""
import json, os, statistics as st, subprocess, sys, threading, time, urllib.request, pathlib
OLL = os.path.expandvars(r"%LOCALAPPDATA%\Programs\Ollama\lib\ollama")
SRV = os.environ.get("SRV", OLL + r"\llama-server.exe")
MODELS = {"27b": os.environ.get("MODELL_27B"), "qwen4": os.environ.get("MODELL_QWEN4")}
SRC = pathlib.Path(__file__).resolve().parents[3] / "proletariallm" / "src"
name, model, slots, chars, extra = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4]), sys.argv[5:]
here = pathlib.Path(__file__).resolve().parent; PORT = 8099; GEN = 256
def get(url, body=None, t=170):
    r = urllib.request.Request(url, json.dumps(body).encode() if body is not None else None, {"content-type": "application/json"})
    with urllib.request.urlopen(r, timeout=t) as x: return json.loads(x.read())
if get("http://127.0.0.1:11434/api/ps", t=5).get("models"): sys.exit("ABBRUCH: Ollama benutzt die Karte")
def join(*ds): return "\n".join(p.read_text(encoding="utf8") for d in ds for p in sorted((SRC / d).rglob("*.ts")))
texts = [join("core/firma", "core/agent", "core/app")[:chars], join("core/plan", "client", "runtime")[:chars], join("runtime", "provider", "config")[:chars]]
sample = {"temperature": 0.7, "top_p": 0.8 if model == "qwen4" else 0.9}
if model == "qwen4": sample.update(top_k=20, min_p=0, presence_penalty=1.5)
def chat(s, n, seed=1):
    return get(f"http://127.0.0.1:{PORT}/v1/chat/completions", {"model": "x", "id_slot": s, "max_tokens": n, "cache_prompt": True, "ignore_eos": n > 1, "seed": seed, **sample,
        "messages": [{"role": "user", "content": texts[s] + "\n\nSchreibe für den wichtigsten Teil dieses Codes Tests mit bun:test. Antworte nur mit Code."}]})["timings"]
env = dict(os.environ)
if SRV.startswith(OLL): env.update(PATH=os.pathsep.join([OLL, OLL + r"\vulkan", env["PATH"]]), GGML_BACKEND_PATH=OLL + r"\vulkan\ggml-vulkan.dll")
log = open(here / f"b3-{name}.log", "w", encoding="utf8", errors="replace")
args = [SRV, "--model", MODELS[model], "--host", "127.0.0.1", "--port", str(PORT), "--no-webui", "--offline", "-np", str(slots), "-ngl", "99", "-fa", "on",
        "-ctk", "q8_0", "-ctv", "q8_0", "--reasoning", "off", "--jinja", *extra]
vf = open(here / f"b3-{name}.vram", "w"); mon = subprocess.Popen(["pwsh", "-NoProfile", "-File", str(here / "speicher.ps1")], stdout=vf)
srv = subprocess.Popen(args, cwd=os.path.dirname(SRV), env=env, stdout=log, stderr=subprocess.STDOUT); res = {"name": name, "args": extra, "chars": chars}
try:
    t = time.time()
    while True:
        if srv.poll() is not None: sys.exit(f"{name}: Server beendet, Code {srv.returncode}")
        try:
            if get(f"http://127.0.0.1:{PORT}/health", t=2).get("status") == "ok": break
        except Exception: pass
        if time.time() - t > 150: sys.exit(f"{name}: nicht bereit")
        time.sleep(.5)
    res["laden_s"] = round(time.time() - t); pre = [chat(s, 1) for s in range(slots)]
    res["prompt"] = pre[0]["prompt_n"]; res["einlesen"] = [round(p["prompt_per_second"]) for p in pre]
    runs = [chat(0, GEN, k) for k in range(1, 1 + int(os.environ.get("SOLO", 3)))]; res["allein"] = [round(r["predicted_per_second"], 1) for r in runs]; res["median"] = st.median(res["allein"])
    if runs[0].get("draft_n"): res["angenommen"] = round(sum(r["draft_n_accepted"] for r in runs) / sum(r["draft_n"] for r in runs), 2)
    if slots > 1:
        both = []
        for k in range(4, 4 + int(os.environ.get("RUNDEN", 2))):
            out = [None] * slots
            def go(i): out[i] = chat(i, GEN, k)
            t = time.time(); th = [threading.Thread(target=go, args=(i,)) for i in range(slots)]; [x.start() for x in th]; [x.join() for x in th]
            both.append(round(sum(o["predicted_n"] for o in out) / (time.time() - t), 1))
        res["zusammen"] = both
finally:
    srv.terminate()
    try: srv.wait(15)
    except subprocess.TimeoutExpired: srv.kill()
    mon.kill(); mon.wait(); vf.close(); log.close()
v = [[float(x) for x in l.replace(",", ".").split()] for l in (here / f"b3-{name}.vram").read_text().splitlines() if len(l.split()) == 4]
if v: res.update(vram=max(x[0] for x in v), geteilt=max(x[1] for x in v), ram_frei_min=min(x[2] for x in v), server_privat=max(x[3] for x in v))
print(json.dumps(res, ensure_ascii=False)); open(here / "ergebnis.jsonl", "a", encoding="utf8").write(json.dumps(res, ensure_ascii=False) + "\n")
