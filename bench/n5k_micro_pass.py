import os, json, time, urllib.request, urllib.error, subprocess, sys
from concurrent.futures import ThreadPoolExecutor

EVAL = "/tmp/n5k_eval"
MODEL = sys.argv[1] if len(sys.argv) > 1 else "gemini-3.6-flash"
SRC = os.path.join(EVAL, "res_%s.json" % MODEL)
OUT = os.path.join(EVAL, "res_micro_pass_%s.json" % MODEL)

env = subprocess.run(["docker", "inspect", "fitdrift", "--format",
                      "{{range .Config.Env}}{{println .}}{{end}}"],
                     capture_output=True, text=True).stdout
K = [l.split("=", 1)[1] for l in env.splitlines() if l.startswith("GEMINI_API_KEY=")][0]

NUTRIENTS = ["sugars", "fiber", "sat_fat", "mono_fat", "poly_fat", "sodium", "potassium",
             "calcium", "magnesium", "iron", "zinc", "vit_c", "vit_d", "vit_b12"]
SCHEMA = {"type": "OBJECT", "properties": {k: {"type": "NUMBER"} for k in NUTRIENTS},
          "required": NUTRIENTS}

PROMPT = """Użytkownik zważył i opisał posiłek. Na podstawie tabel składu żywności policz dla CAŁEGO posiłku:
cukry proste, błonnik, kwasy tłuszczowe nasycone, jedno- i wielonienasycone (g), sód, potas, wapń, magnez,
żelazo, cynk, witaminę C (mg) oraz witaminy D i B12 (µg). Wartości odnieś do podanych gramatur.
Sól ze smażenia i przypraw licz do sodu.

Posiłek: %s"""


def call(items):
    desc = "; ".join("%s %d g" % (i.get("name", "?"), int(i.get("grams") or 0)) for i in items)
    body = {"contents": [{"parts": [{"text": PROMPT % desc}]}],
            "generationConfig": {"responseMimeType": "application/json", "responseSchema": SCHEMA}}
    url = "https://generativelanguage.googleapis.com/v1beta/models/%s:generateContent?key=%s" % (MODEL, K)
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, data=json.dumps(body).encode(),
                                         headers={"Content-Type": "application/json"})
            t = time.time()
            with urllib.request.urlopen(req, timeout=120) as r:
                d = json.loads(r.read())
            txt = d.get("candidates", [{}])[0].get("content", {}).get("parts", [{}])[0].get("text", "")
            um = d.get("usageMetadata", {})
            return {"ok": True, "ms": time.time() - t, "nutrients": json.loads(txt),
                    "in_tok": um.get("promptTokenCount"), "out_tok": um.get("candidatesTokenCount")}
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 503) and attempt < 2:
                time.sleep(3 * (attempt + 1))
                continue
            return {"ok": False, "err": "HTTP %s" % e.code, "detail": e.read()[:160].decode("utf-8", "ignore")}
        except Exception as e:
            if attempt < 2:
                time.sleep(2)
                continue
            return {"ok": False, "err": str(e)[:120]}


src = {r["dish"]: r for r in json.load(open(SRC))}
done = {}
if os.path.exists(OUT):
    done = {r["dish"]: r for r in json.load(open(OUT))}
todo = [d for d in src if d not in done and src[d].get("parsed")]


def work(d):
    r = call((src[d]["parsed"].get("items") or []))
    r["dish"] = d
    r["parsed"] = {"nutrients": r.pop("nutrients", None)} if r.get("ok") else None
    return r


with ThreadPoolExecutor(max_workers=3) as ex:
    for r in ex.map(work, todo):
        done[r["dish"]] = r
        json.dump(list(done.values()), open(OUT, "w"))
print("DONE %d/%d ok=%d" % (len(done), len(src), sum(1 for v in done.values() if v.get("parsed"))))
