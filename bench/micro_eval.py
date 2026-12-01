#!/usr/bin/env python3
"""Mikroskladniki: GT liczone deterministycznie z USDA (basic_foods w bazie FitDrift)
razy gramatury skladnikow z metadanych Nutrition5k. Porownanie z tym, co model podal
sam w polu nutrients. Plus audyt twardych naruszen fizyki/skladu."""
import csv, json, sqlite3, statistics as st, os, re, collections

META = '/tmp/n5k_meta.csv'
DB = '/tmp/fitdrift.db'
RES = '/tmp/n5k_eval/multi'
KEYS = ['sugars', 'fiber', 'sat_fat', 'mono_fat', 'poly_fat', 'sodium', 'potassium',
        'calcium', 'magnesium', 'iron', 'zinc', 'vit_c', 'vit_d', 'vit_b12']
ALIAS = {'sugars_g': 'sugars', 'fiber_g': 'fiber', 'sat_fat_g': 'sat_fat', 'mono_unsat_g': 'mono_fat',
         'poly_unsat_g': 'poly_fat', 'sodium_mg': 'sodium', 'potassium_mg': 'potassium',
         'calcium_mg': 'calcium', 'magnesium_mg': 'magnesium', 'iron_mg': 'iron', 'zinc_mg': 'zinc',
         'vitamin_c_mg': 'vit_c', 'vitamin_d_ug': 'vit_d', 'vitamin_b12_ug': 'vit_b12'}

# reczne przypisania dla nazw, ktorych automat nie zlapie sensownie
OVERRIDE = {
    'salt': 'Salt, table', 'olive oil': 'Oil, olive, salad or cooking', 'pepper': 'Spices, pepper, black',
    'white rice': 'Rice, white, long-grain, regular, cooked', 'vinegar': 'Vinegar, distilled',
    'mixed greens': 'Lettuce, green leaf, raw', 'arugula': 'Arugula, raw', 'spinach (raw)': 'Spinach, raw',
    'lemon juice': 'Lemon juice, raw', 'mustard': 'Mustard, prepared, yellow', 'garlic': 'Garlic, raw',
    'onions': 'Onions, raw', 'cherry tomatoes': 'Tomatoes, red, ripe, raw, year round average',
    'bell peppers': 'Peppers, sweet, red, raw', 'broccoli': 'Broccoli, raw', 'carrot': 'Carrots, raw',
    'cucumbers': 'Cucumber, with peel, raw', 'kale': 'Kale, raw', 'apple': 'Apples, raw, with skin',
    'shallots': 'Shallots, raw', 'parsley': 'Parsley, fresh', 'rosemary': 'Rosemary, fresh',
    'thyme': 'Thyme, fresh', 'strawberries': 'Strawberries, raw', 'banana': 'Bananas, raw',
    'chicken': 'Chicken, broilers or fryers, breast, meat only, cooked, roasted',
    'pork': 'Pork, fresh, loin, tenderloin, separable lean only, cooked, roasted',
    'beef': 'Beef, ground, 85% lean meat / 15% fat, patty, cooked, pan-broiled',
    'tofu': 'Tofu, raw, firm, prepared with calcium sulfate', 'egg': 'Egg, whole, raw, fresh',
    'butter': 'Butter, salted', 'milk': 'Milk, whole, 3.25% milkfat, with added vitamin D',
    'honey': 'Honey', 'sugar': 'Sugars, granulated', 'flour': 'Wheat flour, white, all-purpose, enriched, bleached',
    'bread': 'Bread, white, commercially prepared', 'pasta': 'Pasta, cooked, unenriched, without added salt',
    'potato': 'Potatoes, boiled, cooked without skin, flesh, without salt',
    'sweet potato': 'Sweet potato, cooked, baked in skin, without salt', 'quinoa': 'Quinoa, cooked',
    'oats': 'Oats', 'almonds': 'Nuts, almonds', 'walnuts': 'Nuts, walnuts, english',
    'avocado': 'Avocados, raw, all commercial varieties', 'mushrooms': 'Mushrooms, white, raw',
    'cheese': 'Cheese, cheddar', 'yogurt': 'Yogurt, plain, whole milk', 'salmon': 'Fish, salmon, Atlantic, farmed, cooked, dry heat',
    'tuna': 'Fish, tuna, light, canned in water, drained solids', 'shrimp': 'Crustaceans, shrimp, mixed species, cooked, moist heat',
    'lentils': 'Lentils, mature seeds, cooked, boiled, without salt', 'chickpeas': 'Chickpeas (garbanzo beans, bengal gram), mature seeds, cooked, boiled, without salt',
    'black beans': 'Beans, black, mature seeds, cooked, boiled, without salt', 'corn': 'Corn, sweet, yellow, raw',
    'peas': 'Peas, green, raw', 'green beans': 'Beans, snap, green, raw', 'cabbage': 'Cabbage, raw',
    'celery': 'Celery, raw', 'ginger': 'Ginger root, raw', 'soy sauce': 'Soy sauce made from soy and wheat (shoyu)',
    'sour cream': 'Cream, sour, cultured', 'olives': 'Olives, ripe, canned (small-extra large)',
    'peanut butter': 'Peanut butter, smooth style, without salt', 'mayonnaise': 'Salad dressing, mayonnaise, regular',
    'flaxseed': 'Seeds, flaxseed', 'chia seeds': 'Seeds, chia seeds, dried', 'basil': 'Basil, fresh',
    'cilantro': 'Coriander (cilantro) leaves, raw', 'mint': 'Peppermint, fresh', 'sesame oil': 'Oil, sesame, salad or cooking',
    'balsamic vinegar': 'Vinegar, balsamic', 'parmesan': 'Cheese, parmesan, grated', 'mozzarella': 'Cheese, mozzarella, whole milk',
}


def norm(s):
    return re.sub(r'[^a-z0-9% ]', ' ', s.lower()).strip()


def main():
    # 1. GT z metadanych
    meta = {}
    for r in csv.reader(open(META)):
        ing, i = [], 6
        while i + 2 < len(r):
            try:
                ing.append((r[i + 1], float(r[i + 2])))
            except Exception:
                pass
            i += 7
        meta[r[0]] = (float(r[2]), ing)

    db = sqlite3.connect(DB)
    foods = {}
    for name_en, kcal, nut in db.execute('select name_en, kcal, nutrients from basic_foods'):
        if nut:
            try:
                foods[name_en] = (kcal, json.loads(nut))
            except Exception:
                pass
    by_norm = collections.defaultdict(list)
    for n in foods:
        by_norm[norm(n)].append(n)

    def match(name):
        q = norm(name)
        if name.lower() in OVERRIDE and OVERRIDE[name.lower()] in foods:
            return OVERRIDE[name.lower()]
        if q in by_norm:
            return sorted(by_norm[q], key=len)[0]
        # tokenowe: wszystkie slowa zapytania w nazwie USDA, wybierz najkrotsza (najbardziej generyczna)
        toks = [t for t in q.split() if len(t) > 2]
        if not toks:
            return None
        cands = [n for n in foods if all(t in norm(n) for t in toks)]
        if not cands:
            return None
        cands.sort(key=lambda n: (len(n), n))
        return cands[0]

    sample = json.load(open('/tmp/n5k_sample.json'))
    gt, coverage, unmapped = {}, {}, collections.Counter()
    for s in sample:
        d = s['dish']
        if d not in meta:
            continue
        total, ing = meta[d]
        acc = {k: 0.0 for k in KEYS}
        cov = 0.0
        for nm, g in ing:
            f = match(nm)
            if not f:
                unmapped[nm.lower()] += 1
                continue
            cov += g
            kcal, nut = foods[f]
            for k in KEYS:
                acc[k] += (nut.get(k) or 0) * g / 100.0
        gt[d] = acc
        coverage[d] = cov / total if total else 0

    good = [d for d, c in coverage.items() if c >= 0.85]
    print('GT: %d dan, pokrycie masy >=85%% dla %d dan (mediana pokrycia %.0f%%)'
          % (len(gt), len(good), 100 * st.median(coverage.values())))
    print('najczestsze nieprzypisane:', [f'{k}x{v}' for k, v in unmapped.most_common(8)])

    # 2. ocena modeli
    out = []
    for fn in sorted(os.listdir(RES)):
        if not fn.startswith('res_'):
            continue
        model = fn[4:-5]
        data = {r['dish']: r for r in json.load(open(os.path.join(RES, fn)))}
        ape, nr, hall, viol = collections.defaultdict(list), [0, 0], [0, 0], collections.Counter()
        for d in good:
            r = data.get(d)
            if not r or not r.get('parsed'):
                continue
            p = r['parsed']
            n = p.get('nutrients') or {}
            if isinstance(n, str):
                try:
                    n = json.loads(n)
                except Exception:
                    n = {}
            n = {ALIAS.get(k, k): v for k, v in n.items() if isinstance(v, (int, float))}
            items = p.get('items') or []
            kcal = sum(i.get('calories', 0) for i in items)
            fat = sum(i.get('fat_g', 0) for i in items)
            carb = sum(i.get('carbs_g', 0) for i in items)
            prot = sum(i.get('protein_g', 0) for i in items)
            # Atwater
            if kcal > 50 and abs(4 * prot + 4 * carb + 9 * fat - kcal) > 0.25 * kcal:
                viol['atwater'] += 1
            for k in KEYS:
                v = n.get(k)
                if v is None:
                    nr[0] += 1
                else:
                    nr[1] += 1
                    g = gt[d][k]
                    if g > 0:
                        ape[k].append(abs(v - g) / g * 100)
                    elif v > 0:
                        hall[0] += 1
                    hall[1] += 1
            # naruszenia skladu
            if n.get('sat_fat', 0) + n.get('mono_fat', 0) + n.get('poly_fat', 0) > 1.15 * fat + 0.5:
                viol['fat'] += 1
            if n.get('sugars', 0) > 1.15 * carb + 0.5:
                viol['sugars'] += 1
        allape = [x for k in KEYS for x in ape[k]]
        out.append({
            'model': model, 'dishes': len(good),
            'micro_nr': round(100 * nr[0] / max(1, nr[0] + nr[1]), 1),
            'micro_mape': round(st.mean(allape), 1) if allape else None,
            'micro_med': round(st.median(allape), 1) if allape else None,
            'halluc': round(100 * hall[0] / max(1, hall[1]), 1),
            'viol': dict(viol),
            'per_nutrient': {k: (round(st.mean(v), 0) if v else None) for k, v in ape.items()},
        })
    json.dump(out, open('/tmp/n5k_eval/micro.json', 'w'), indent=1)
    print('%-24s %5s %7s %7s %8s %8s %s' % ('model', 'n', 'NR%', 'MAPE%', 'med%', 'hall%', 'violacje'))
    for o in out:
        print('%-24s %5d %7.1f %7s %8s %8s %s' % (o['model'], o['dishes'], o['micro_nr'], o['micro_mape'] or '-',
                                                  o['micro_med'] or '-', o['halluc'], o['viol']))


if __name__ == '__main__':
    main()


def consistency():
    """Czy model zna sklad produktow? Bierzemy JEGO wlasne pozycje (nazwa+gramy),
    liczymy mikro z USDA i porownujemy z mikro, ktore podal sam."""
    db = sqlite3.connect(DB)
    rows = [(n, pl, nut) for n, pl, nut in db.execute('select name_en, name_pl, nutrients from basic_foods') if nut]
    idx = collections.defaultdict(list)
    for n, pl, nut in rows:
        for nm in (n, pl):
            if nm:
                idx[norm(nm)].append((n, pl, json.loads(nut)))

    def look(name):
        q = norm(name)
        if q in idx:
            return sorted(idx[q], key=lambda t: len(t[0]))[0]
        toks = [t for t in q.split() if len(t) > 3]
        if not toks:
            return None
        for k, v in idx.items():
            if all(t in k for t in toks):
                return sorted(v, key=lambda t: len(t[0]))[0]
        return None

    print()
    print('%-22s %6s %6s %6s %6s %6s %6s' % ('model', 'pokrycie', 'kcal', 'sod', 'zelazo', 'wapn', 'B12'))
    for fn in sorted(os.listdir(RES)):
        if not fn.startswith('res_'):
            continue
        data = json.load(open(os.path.join(RES, fn)))
        ratios = collections.defaultdict(list)
        covs, kcalr = [], []
        for r in data:
            p = r.get('parsed')
            if not p:
                continue
            n = p.get('nutrients') or {}
            if isinstance(n, str):
                try:
                    n = json.loads(n)
                except Exception:
                    continue
            n = {ALIAS.get(k, k): v for k, v in n.items() if isinstance(v, (int, float))}
            if not n:
                continue
            items = p.get('items') or []
            usda = collections.defaultdict(float)
            matched = total = 0.0
            for it in items:
                g = it.get('grams') or 0
                total += g
                m = look(it.get('name') or '')
                if not m:
                    continue
                matched += g
                for k in KEYS:
                    usda[k] += (m[2].get(k) or 0) * g / 100
            if total <= 0:
                continue
            covs.append(matched / total)
            if usda['sodium'] > 0 and n.get('sodium'):
                kcalr.append(n['sodium'] / usda['sodium'])
            for k in KEYS:
                if usda[k] > 1e-6 and n.get(k):
                    ratios[k].append(n[k] / usda[k])
        if not ratios:
            continue
        med = lambda k: ('%.2f' % st.median(ratios[k])) if ratios.get(k) else '-'
        print('%-22s %6.0f%% %6s %6s %6s %6s %6s' % (fn[4:-5], 100 * st.mean(covs), med('sugars'), med('sodium'),
                                                     med('iron'), med('calcium'), med('vit_b12')))
