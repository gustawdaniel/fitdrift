import os, json, base64, time, urllib.request, urllib.error, subprocess, sys
from concurrent.futures import ThreadPoolExecutor

EVAL = "/tmp/n5k_eval"
MODELS = sys.argv[1].split(",") if len(sys.argv) > 1 else ["gemini-3-flash-preview"]

env = subprocess.run(
    ["docker", "inspect", "fitdrift", "--format", "{{range .Config.Env}}{{println .}}{{end}}"],
    capture_output=True, text=True).stdout
K = [l.split("=", 1)[1] for l in env.splitlines() if l.startswith("GEMINI_API_KEY=")][0]

# dokladnie ten sam prompt i schemat co w aplikacji (src/lib/server/gemini.ts)
RULES = """Zasady:
- Rozbij posiłek na osobne składniki (np. ryż, kurczak, sos, surówka, pieczywo, napój) i dla każdego podaj gramaturę oraz kcal, białko, tłuszcz i węglowodany dla TEJ gramatury.
- Uwzględnij tłuszcz użyty do smażenia lub polania (olej, masło), sosy i dressingi — to najczęściej pomijane kalorie.
- Jeśli widać opakowanie lub etykietę z wartościami odżywczymi, użyj ich zamiast szacunku.
- Nazwy po polsku, krótkie (np. "Pierś z kurczaka, grillowana").
- nutrients: dla CAŁEGO posiłku podaj cukry proste, błonnik, kwasy tłuszczowe nasycone, jedno- i wielonienasycone (g), sód, potas, wapń, magnez, żelazo, cynk, witaminę C (mg) oraz witaminy D i B12 (µg) — typowe wartości z tabel składu żywności; sól ze smażenia i przypraw licz do sodu.
- confidence: "high" gdy składniki i porcje są jednoznaczne, "medium" przy typowym daniu z niepewną porcją, "low" gdy zdjęcie jest niewyraźne lub danie nie do rozpoznania."""

PHOTO_PROMPT = """Na zdjęciu jest posiłek. Rozpoznaj wszystko, co jest na talerzu/w naczyniu. Wielkość porcji oszacuj z kontekstu: średnica talerza ~26 cm, łyżka ~15 cm, widelec ~19 cm, szklanka ~250 ml; porównaj objętość jedzenia z tymi przedmiotami.
""" + RULES

ITEM = {"type": "OBJECT", "properties": {
    "name": {"type": "STRING"}, "grams": {"type": "NUMBER"}, "calories": {"type": "NUMBER"},
    "protein_g": {"type": "NUMBER"}, "fat_g": {"type": "NUMBER"}, "carbs_g": {"type": "NUMBER"}},
    "required": ["name", "grams", "calories", "protein_g", "fat_g", "carbs_g"]}
NUTRIENTS = ["sugars", "fiber", "sat_fat", "mono_fat", "poly_fat", "sodium", "potassium",
             "calcium", "magnesium", "iron", "zinc", "vit_c", "vit_d", "vit_b12"]
SCHEMA = {"type": "OBJECT", "properties": {
    "dish": {"type": "STRING"},
    "items": {"type": "ARRAY", "items": ITEM},
    "confidence": {"type": "STRING", "enum": ["high", "medium", "low"]},
    "nutrients": {"type": "OBJECT", "properties": {k: {"type": "NUMBER"} for k in NUTRIENTS},
                  "required": NUTRIENTS},
    "note": {"type": "STRING"}}, "required": ["dish", "items", "confidence", "nutrients"]}


def call(model, b64img):
    body = {"contents": [{"parts": [
        {"inline_data": {"mime_type": "image/jpeg", "data": b64img}},
        {"text": PHOTO_PROMPT}]}],
        "generationConfig": {"responseMimeType": "application/json", "responseSchema": SCHEMA}}
    url = "https://generativelanguage.googleapis.com/v1beta/models/%s:generateContent?key=%s" % (model, K)
    t = time.time()
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, data=json.dumps(body).encode(),
                                         headers={"Content-Type": "application/json"})
            with urllib.request.urlopen(req, timeout=180) as r:
                d = json.loads(r.read())
            el = time.time() - t
            cand = d.get("candidates", [{}])[0]
            txt = cand.get("content", {}).get("parts", [{}])[0].get("text", "")
            try:
                parsed = json.loads(txt)
                err = None
            except Exception as e:
                parsed, err = None, "bad_json:" + str(e)[:60]
            um = d.get("usageMetadata", {})
            return {"ok": True, "ms": el, "parsed": parsed, "err": err,
                    "in_tok": um.get("promptTokenCount"), "out_tok": um.get("candidatesTokenCount"),
                    "thought_tok": um.get("thoughtsTokenCount")}
        except urllib.error.HTTPError as e:
            body_txt = e.read()[:200]
            if e.code in (429, 500, 503) and attempt < 2:
                time.sleep(3 * (attempt + 1))
                continue
            return {"ok": False, "ms": time.time() - t, "err": "HTTP %s" % e.code, "detail": body_txt.decode("utf-8", "ignore")[:160]}
        except Exception as e:
            if attempt < 2:
                time.sleep(2)
                continue
            return {"ok": False, "ms": time.time() - t, "err": str(e)[:120]}


def run(model):
    out_path = os.path.join(EVAL, "res_req_%s.json" % model)
    done = {}
    if os.path.exists(out_path):
        done = {r["dish"]: r for r in json.load(open(out_path))}
    sample = json.load(open(os.path.join(EVAL, "sample.json")))
    todo = [d for d in sample if d["dish"] not in done]
    print("%s: %d/%d to do" % (model, len(todo), len(sample)), flush=True)

    def work(d):
        p = os.path.join(EVAL, "imgs", d["dish"] + ".jpg")
        b64 = base64.b64encode(open(p, "rb").read()).decode()
        r = call(model, b64)
        r["dish"] = d["dish"]
        return r

    with ThreadPoolExecutor(max_workers=4) as ex:
        for r in ex.map(work, todo):
            done[r["dish"]] = r
            json.dump(list(done.values()), open(out_path, "w"))
    ok = sum(1 for r in done.values() if r.get("ok") and r.get("parsed"))
    print("%s DONE ok=%d/%d" % (model, ok, len(done)), flush=True)


for m in MODELS:
    run(m)
print("ALL DONE", flush=True)
