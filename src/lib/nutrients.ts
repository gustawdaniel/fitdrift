/**
 * Składniki szczegółowe (poza kcal i makro). Jedna lista dla bazy, importów, Gemini, MCP i UI.
 * ref = referencyjna wartość spożycia (RWS, rozp. UE 1169/2011) albo limit:
 *   kind 'max' — nie przekraczać (cukry, nasycone, sód: WHO), 'min' — osiągnąć (błonnik: EFSA),
 *   'rws' — dzienna wartość referencyjna dla witamin i minerałów.
 */
export const NUTRIENTS = [
	{ key: 'sugars', label: 'Cukry proste', short: 'Cukry', unit: 'g', group: 'carbs', ref: 50, kind: 'max', usda: 269, off: 'sugars_100g', offScale: 1 },
	{ key: 'fiber', label: 'Błonnik', short: 'Błonnik', unit: 'g', group: 'carbs', ref: 25, kind: 'min', usda: 291, off: 'fiber_100g', offScale: 1 },
	{ key: 'sat_fat', label: 'Nasycone', short: 'Nasycone', unit: 'g', group: 'fat', ref: 20, kind: 'max', usda: 606, off: 'saturated-fat_100g', offScale: 1 },
	{ key: 'mono_fat', label: 'Jednonienasycone', short: 'Jednonienas.', unit: 'g', group: 'fat', ref: null, kind: null, usda: 645, off: 'monounsaturated-fat_100g', offScale: 1 },
	{ key: 'poly_fat', label: 'Wielonienasycone', short: 'Wielonienas.', unit: 'g', group: 'fat', ref: null, kind: null, usda: 646, off: 'polyunsaturated-fat_100g', offScale: 1 },
	{ key: 'sodium', label: 'Sód', short: 'Sód', unit: 'mg', group: 'micro', ref: 2000, kind: 'max', usda: 307, off: 'sodium_100g', offScale: 1000 },
	{ key: 'potassium', label: 'Potas', short: 'Potas', unit: 'mg', group: 'micro', ref: 2000, kind: 'rws', usda: 306, off: 'potassium_100g', offScale: 1000 },
	{ key: 'calcium', label: 'Wapń', short: 'Wapń', unit: 'mg', group: 'micro', ref: 800, kind: 'rws', usda: 301, off: 'calcium_100g', offScale: 1000 },
	{ key: 'magnesium', label: 'Magnez', short: 'Magnez', unit: 'mg', group: 'micro', ref: 375, kind: 'rws', usda: 304, off: 'magnesium_100g', offScale: 1000 },
	{ key: 'iron', label: 'Żelazo', short: 'Żelazo', unit: 'mg', group: 'micro', ref: 14, kind: 'rws', usda: 303, off: 'iron_100g', offScale: 1000 },
	{ key: 'zinc', label: 'Cynk', short: 'Cynk', unit: 'mg', group: 'micro', ref: 10, kind: 'rws', usda: 309, off: 'zinc_100g', offScale: 1000 },
	{ key: 'vit_c', label: 'Witamina C', short: 'Wit. C', unit: 'mg', group: 'micro', ref: 80, kind: 'rws', usda: 401, off: 'vitamin-c_100g', offScale: 1000 },
	{ key: 'vit_d', label: 'Witamina D', short: 'Wit. D', unit: 'µg', group: 'micro', ref: 5, kind: 'rws', usda: 328, off: 'vitamin-d_100g', offScale: 1_000_000 },
	{ key: 'vit_b12', label: 'Witamina B12', short: 'Wit. B12', unit: 'µg', group: 'micro', ref: 2.5, kind: 'rws', usda: 418, off: 'vitamin-b12_100g', offScale: 1_000_000 }
] as const;

export type NutrientKey = (typeof NUTRIENTS)[number]['key'];
export type Nutrients = Partial<Record<NutrientKey, number>>;
export const NUTRIENT_KEYS = NUTRIENTS.map((n) => n.key) as NutrientKey[];

/** Wartości z dowolnego obiektu: tylko znane klucze i skończone liczby ≥ 0. */
export function pickNutrients(src: unknown): Nutrients {
	const out: Nutrients = {};
	if (!src || typeof src !== 'object') return out;
	for (const k of NUTRIENT_KEYS) {
		const v = (src as Record<string, unknown>)[k];
		if (typeof v === 'number' && Number.isFinite(v) && v >= 0) out[k] = v;
	}
	return out;
}

/** Skaluje wartości (np. z porcji 100 g na zjedzone gramy), zaokrąglając zależnie od jednostki. */
export function scaleNutrients(n: Nutrients | undefined | null, k: number): Nutrients {
	const out: Nutrients = {};
	if (!n) return out;
	for (const def of NUTRIENTS) {
		const v = n[def.key];
		if (v == null) continue;
		const x = v * k;
		const step = def.unit === 'µg' ? 100 : def.unit === 'mg' && x >= 10 ? 1 : 10;
		out[def.key] = Math.round(x * step) / step;
	}
	return out;
}
