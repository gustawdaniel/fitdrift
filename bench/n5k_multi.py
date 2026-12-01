#!/usr/bin/env python3
"""Benchmark OpenAI / Anthropic na tych samych 40 daniach Nutrition5k,
z DOKLADNIE tym samym promptem i schematem co fitdrift (gemini.ts)."""
import base64, json, os, statistics as st, sys, time, urllib.request

IMG = '/tmp/n5k_jpg'
OUT = '/tmp/n5k_eval/multi'
os.makedirs(OUT, exist_ok=True)

NUTRIENTS = ['sugars_g', 'fiber_g', 'sat_fat_g', 'mono_unsat_g', 'poly_unsat_g', 'sodium_mg',
             'potassium_mg', 'calcium_mg', 'magnesium_mg', 'iron_mg', 'zinc_mg', 'vitamin_c_mg',
             'vitamin_d_ug', 'vitamin_b12_ug']

RULES = """Zasady:
- Rozbij posilek na osobne skladniki (np. ryz, kurczak, sos, surowka, pieczywo, napoj) i dla kazdego podaj gramature oraz kcal, bialko, tluszcz i weglowodany dla TEJ gramatury.
- Uwzglednij tluszcz uzyty do smazenia lub polania (olej, maslo), sosy i dressingi - to najczesciej pomijane kalorie.
- Jesli widac opakowanie lub etykiete z wartosciami odzywczymi, uzyj ich zamiast szacunku.
- Nazwy po polsku, krotkie (np. "Piers z kurczaka, grillowana").
- nutrients: dla CALEGO posilku podaj cukry proste, blonnik, kwasy tluszczowe nasycone, jedno- i wielonienasycone (g), sod, potas, wapn, magnez, zelazo, cynk, witamine C (mg) oraz witaminy D i B12 (ug) - typowe wartosci z tabel skladu zywnosci; sol ze smazenia i przypraw licz do sodu.
- confidence: "high" gdy skladniki i porcje sa jednoznaczne, "medium" przy typowym daniu z niepewna porcja, "low" gdy zdjecie jest niewyrazne lub danie nie do rozpoznania."""

PHOTO_PROMPT = ("Na zdjeciu jest posilek. Rozpoznaj wszystko, co jest na talerzu/naczyniu. "
                "Wielkosc porcji oszacuj z kontekstu: srednica talerza ~26 cm, lyzka ~15 cm, widelec ~19 cm, "
                "szklanka ~250 ml; porownaj objetosc jedzenia z tymi przedmiotami.\n" + RULES)

ITEM = {"type": "object", "properties": {
    "name": {"type": "string"}, "grams": {"type": "number"}, "calories": {"type": "number"},
    "protein_g": {"type": "number"}, "fat_g": {"type": "number"}, "carbs_g": {"type": "number"}},
    "required": ["name", "grams", "calories", "protein_g", "fat_g", "carbs_g"],
    "additionalProperties": False}

SCHEMA = {"type": "object", "properties": {
    "dish": {"type": "string"},
    "items": {"type": "array", "items": ITEM},
    "confidence": {"type": "string", "enum": ["high", "medium", "low"]},
    "nutrients": {"type": "object", "properties": {k: {"type": "number"} for k in NUTRIENTS},
                  "required": NUTRIENTS, "additionalProperties": False},
    "note": {"type": "string"}},
    "required": ["dish", "items", "confidence", "nutrients", "note"],
    "additionalProperties": False}


def post(url, payload, headers, timeout=300):
    req = urllib.request.Request(url, data=json.dumps(payload).encode(), headers=headers, method='POST')
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read())


def call_openai(model, b64):
    key = os.environ['OPENAI_API_KEY']
    payload = {
        "model": model,
        "messages": [{"role": "user", "content": [
            {"type": "image_url", "image_url": {"url": "data:image/jpeg;base64," + b64}},
            {"type": "text", "text": PHOTO_PROMPT}]}],
        "response_format": {"type": "json_schema", "json_schema": {"name": "food", "strict": True, "schema": SCHEMA}},
    }
    if model.startswith('gpt-5'):
        payload["reasoning_effort"] = "high"
    t = time.time()
    d = post("https://api.openai.com/v1/chat/completions", payload,
             {"Authorization": "Bearer " + key, "Content-Type": "application/json"})
    ms = int((time.time() - t) * 1000)
    txt = d['choices'][0]['message']['content']
    usage = d.get('usage', {})
    return ms, json.loads(txt), None, {"prompt": usage.get('prompt_tokens'),
                                       "out": usage.get('completion_tokens'),
                                       "reasoning": (usage.get('completion_tokens_details') or {}).get('reasoning_tokens')}


def call_openai_responses(model, b64):
    """gpt-5-pro dziala tylko na /v1/responses."""
    key = os.environ['OPENAI_API_KEY']
    payload = {
        "model": model,
        "input": [{"role": "user", "content": [
            {"type": "input_image", "image_url": "data:image/jpeg;base64," + b64},
            {"type": "input_text", "text": PHOTO_PROMPT}]}],
        "reasoning": {"effort": "high"},
        "text": {"format": {"type": "json_schema", "name": "food", "strict": True, "schema": SCHEMA}},
    }
    t = time.time()
    d = post("https://api.openai.com/v1/responses", payload,
             {"Authorization": "Bearer " + key, "Content-Type": "application/json"})
    ms = int((time.time() - t) * 1000)
    txt = d.get('output_text') or ''.join(
        c.get('text', '') for o in d.get('output', []) for c in o.get('content', []) if c.get('type') == 'output_text')
    u = d.get('usage', {})
    return ms, json.loads(txt), None, {"prompt": u.get('input_tokens'), "out": u.get('output_tokens'),
                                       "reasoning": (u.get('output_tokens_details') or {}).get('reasoning_tokens')}


def call_anthropic(model, b64):
    key = os.environ['ANTHROPIC_API_KEY']
    payload = {
        "model": model, "max_tokens": 8000,
        "messages": [{"role": "user", "content": [
            {"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": b64}},
            {"type": "text", "text": PHOTO_PROMPT}]}],
        "tools": [{"name": "food", "description": "Zwroc analize posilku", "input_schema": SCHEMA}],
        "tool_choice": {"type": "auto"},
    }
    t = time.time()
    d = post("https://api.anthropic.com/v1/messages", payload,
             {"x-api-key": key, "anthropic-version": "2023-06-01", "Content-Type": "application/json"})
    ms = int((time.time() - t) * 1000)
    tools = [c for c in d['content'] if c['type'] == 'tool_use']
    if tools:
        out = tools[0]['input']
    else:
        import re
        txt = ''.join(c.get('text', '') for c in d['content'])
        out = json.loads(re.search(r'\{.*\}', txt, re.S).group(0))
    u = d.get('usage', {})
    return ms, out, None, {"prompt": u.get('input_tokens'), "out": u.get('output_tokens'), "reasoning": None}


def run(model, fn):
    sample = json.load(open('/tmp/n5k_sample.json'))
    path = os.path.join(OUT, 'res_%s.json' % model.replace('/', '_'))
    res = []
    if os.path.exists(path):
        res = json.load(open(path))
    done = {r['dish'] for r in res}
    for s in sample:
        if s['dish'] in done:
            continue
        img = os.path.join(IMG, s['dish'] + '.jpg')
        b64 = base64.b64encode(open(img, 'rb').read()).decode()
        err, parsed, ms, usage = None, None, 0, {}
        for attempt in range(3):
            try:
                ms, parsed, err, usage = fn(model, b64)
                if parsed:
                    break
            except Exception as e:
                err = str(e)[:400]
                body = getattr(e, 'read', lambda: b'')()
                if body:
                    err += ' | ' + body.decode()[:300]
                time.sleep(3 + 5 * attempt)
        res.append({"dish": s['dish'], "ms": ms, "parsed": parsed, "err": err, "usage": usage,
                    "truth": {"kcal": s['kcal'], "fat": s['fat'], "carb": s['carb'], "prot": s['prot'], "mass": s['mass']}})
        print(model, s['dish'], 'ok' if parsed else 'FAIL %s' % (err or '')[:120], ms, flush=True)
        json.dump(res, open(path, 'w'))
    print('DONE', model, len(res), flush=True)


if __name__ == '__main__':
    for arg in sys.argv[1:]:
        name, prov = arg.split('=')
        run(name, call_openai if prov == 'openai' else call_anthropic)
