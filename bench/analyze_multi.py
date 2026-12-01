#!/usr/bin/env python3
"""Metryki makro dla wynikow OpenAI/Anthropic (te same 40 dan, ten sam prompt co w aplikacji)."""
import json, os, statistics as st

RES = '/tmp/n5k_eval/multi'


def metrics(rows):
    ape, bias, kcal = [], [], []
    pr, fa, ca, ma, mass = [], [], [], [], []
    for r in rows:
        p = r.get('parsed')
        if not p:
            continue
        t = r['truth']
        items = p.get('items') or []
        k = sum(i.get('calories', 0) for i in items)
        f = sum(i.get('fat_g', 0) for i in items)
        c = sum(i.get('carbs_g', 0) for i in items)
        prt = sum(i.get('protein_g', 0) for i in items)
        m = sum(i.get('grams', 0) for i in items)
        if t['kcal'] <= 0 or k <= 0:
            continue
        ape.append(abs(k - t['kcal']) / t['kcal'] * 100)
        bias.append((k - t['kcal']) / t['kcal'] * 100)
        kcal.append((k, t['kcal']))
        pr.append(abs(prt - t['prot'])); fa.append(abs(f - t['fat']))
        ca.append(abs(c - t['carb'])); ma.append(abs(m - t['mass']))
        if t['mass'] > 0:
            mass.append(abs(m - t['mass']) / t['mass'] * 100)
    if not ape:
        return {}
    n = len(ape); ks = sorted(ape)
    return {"n": n, "mape": round(st.mean(ape), 1), "med": round(st.median(ape), 1),
            "p90": round(ks[min(int(0.9 * n), n - 1)], 1), "bias": round(st.mean(bias), 1),
            "w20": round(100 * sum(a <= 20 for a in ape) / n), "w30": round(100 * sum(a <= 30 for a in ape) / n),
            "w50": round(100 * sum(a <= 50 for a in ape) / n),
            "mae_prot": round(st.mean(pr), 1), "mae_fat": round(st.mean(fa), 1),
            "mae_carb": round(st.mean(ca), 1), "mae_kcal": round(st.mean(ma), 0),
            "mass_mape": round(st.mean(mass), 0) if mass else None}


TRUTH = {s['dish']: s for s in json.load(open('/tmp/n5k_sample.json'))}


def load(fn):
    data = json.load(open(os.path.join(RES, fn)))
    for r in data:
        if 'truth' not in r:
            s = TRUTH.get(r['dish'], {})
            r['truth'] = {'kcal': s.get('kcal', 0), 'fat': s.get('fat', 0), 'carb': s.get('carb', 0),
                          'prot': s.get('prot', 0), 'mass': s.get('mass', 0)}
        if r.get('ms', 0) < 2000:  # pliki Gemini maja sekundy
            r['ms'] = r['ms'] * 1000
        u = r.get('usage') or {}
        if not u:
            r['usage'] = {'out': r.get('out_tok'), 'reasoning': r.get('thought_tok')}
    return data


out = []
for fn in sorted(os.listdir(RES)):
    if not fn.startswith('res_'):
        continue
    model = fn[4:-5]
    data = load(fn)
    ok = [r for r in data if r.get('parsed')]
    lat = sorted(r['ms'] / 1000 for r in ok)
    big = [r for r in ok if r['truth']['kcal'] >= 150]
    out.append({"model": model, "ok": len(ok), "fail": len(data) - len(ok),
                "all_dishes": metrics(data), "kcal_ge150": metrics(big),
                "latency_s": {"mean": round(st.mean(lat), 1) if lat else None,
                              "p50": round(lat[len(lat) // 2], 1) if lat else None,
                              "p95": round(lat[min(int(0.95 * len(lat)), len(lat) - 1)], 1) if lat else None},
                "thought_tokens_mean": round(st.mean([(r.get('usage') or {}).get('reasoning') or 0 for r in ok])) if ok else 0,
                "total_usage_out": sum((r.get('usage') or {}).get('out') or 0 for r in ok)})
json.dump(out, open('/tmp/n5k_eval/multi_summary.json', 'w'), indent=1)

print('%-22s %6s %5s %6s %6s %6s %6s %6s %7s %7s %6s' % (
    'model', 'ok', 'MAPE', 'med', 'p90', 'bias', 'w20', 'w30', 'p50s', 'p95s', 'think'))
for o in out:
    a = o['all_dishes']; l = o['latency_s']
    print('%-22s %4s/%-2s %6s %6s %6s %6s %6s %6s %7s %7s %6s' % (
        o['model'], o['ok'], o['ok'] + o['fail'], a.get('mape'), a.get('med'), a.get('p90'), a.get('bias'),
        a.get('w20'), a.get('w30'), l.get('p50'), l.get('p95'), o['thought_tokens_mean']))
print()
print('%-22s %6s %6s %6s %6s %6s %9s %9s' % ('model', 'MAE_p', 'MAE_f', 'MAE_c', 'MAE_g', 'mass%', 'MAPE>=150', 'bias>=150'))
for o in out:
    a = o['all_dishes']; b = o['kcal_ge150']
    print('%-22s %6s %6s %6s %6s %6s %9s %9s' % (o['model'], a.get('mae_prot'), a.get('mae_fat'), a.get('mae_carb'),
                                                 a.get('mae_kcal'), a.get('mass_mape'), b.get('mape'), b.get('bias')))

# --- kalibracja: dzielimy predykcje przez (1+bias/100) i liczymy MAPE ponownie
print()
print('%-22s %8s %8s %8s' % ('model', 'MAPE raw', 'kalib.', 'zysk'))
for fn_ in sorted(os.listdir(RES)):
    if not fn_.startswith('res_'):
        continue
    data = load(fn_)
    pairs = []
    for r in data:
        p = r.get('parsed')
        if not p or r['truth']['kcal'] <= 0:
            continue
        k = sum(i.get('calories', 0) for i in (p.get('items') or []))
        if k > 0:
            pairs.append((k, r['truth']['kcal']))
    if not pairs:
        continue
    raw = st.mean(abs(k - t) / t * 100 for k, t in pairs)
    fac = st.mean(k / t for k, t in pairs)
    cal = st.mean(abs(k / fac - t) / t * 100 for k, t in pairs)
    print('%-22s %8.1f %8.1f %8.1f  (factor %.2f, n=%d)' % (fn_[4:-5], raw, cal, raw - cal, fac, len(pairs)))
