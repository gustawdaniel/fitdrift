import { NUTRIENTS, scaleNutrients, type Nutrients } from '../nutrients';
import type { FoodEstimate, Per100 } from '../types';

export interface OffProduct {
	code: string;
	name: string;
	brands: string | null;
	package_grams: number | null;
	serving_grams: number | null;
	per100: Per100;
}

function num(v: unknown): number | null {
	return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** Wyciąga gramy z pola `quantity`/`serving_size` OFF, np. "400 g e" → 400, "1 l" → 1000. */
export function parseGrams(quantity: unknown): number | null {
	if (typeof quantity !== 'string' || !quantity) return null;
	const m = quantity.match(/(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|cl)?/i);
	if (!m) return null;
	let v = parseFloat(m[1].replace(',', '.'));
	const unit = (m[2] ?? 'g').toLowerCase();
	if (unit === 'kg') v *= 1000;
	else if (unit === 'l') v *= 1000;
	else if (unit === 'cl') v *= 10;
	return Math.round(v);
}

function toBrands(brands: unknown): string | null {
	if (Array.isArray(brands)) {
		const s = brands.filter(Boolean).join(', ');
		return s || null;
	}
	return typeof brands === 'string' && brands ? brands : null;
}

/** Pobiera produkt po kodzie kreskowym. Zwraca null, gdy nie znaleziono. */
export async function fetchProductByBarcode(barcode: string): Promise<OffProduct | null> {
	const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json?fields=code,product_name,brands,quantity,serving_size,nutriments`;
	const res = await fetch(url, {
		headers: { 'User-Agent': 'FitDrift/0.1 (personal nutrition tracker)' },
		signal: AbortSignal.timeout(10_000)
	});
	if (res.status === 404) return null;
	if (!res.ok) throw new Error(`Open Food Facts HTTP ${res.status}`);

	const data = await res.json();
	const p = data?.product;
	if (!p) return null;
	return productFromSource(p);
}

/** Wyszukuje produkty po nazwie (index search.openfoodfacts.org). */
export async function searchProducts(query: string, limit = 12): Promise<OffProduct[]> {
	const url = `https://search.openfoodfacts.org/search?q=${encodeURIComponent(query)}&page_size=${limit}`;
	const res = await fetch(url, {
		headers: { 'User-Agent': 'FitDrift/0.1 (personal nutrition tracker)' },
		signal: AbortSignal.timeout(10_000)
	});
	if (!res.ok) throw new Error(`Open Food Facts HTTP ${res.status}`);

	const data = await res.json();
	const hits = (data?.hits ?? []) as Array<{ _source?: Record<string, unknown> }>;
	const out: OffProduct[] = [];
	for (const h of hits) {
		const s = h._source ?? h;
		const p = productFromSource(s);
		if (p && p.per100.kcal != null) out.push(p);
	}
	return out;
}

function productFromSource(s: Record<string, unknown>): OffProduct | null {
	const name = typeof s.product_name === 'string' ? s.product_name : '';
	if (!name) return null;
	const n = (s.nutriments ?? {}) as Record<string, unknown>;
	const kcal = num(n['energy-kcal_100g']);
	return {
		code: typeof s.code === 'string' ? s.code : '',
		name,
		brands: toBrands(s.brands),
		package_grams: parseGrams(s.quantity),
		serving_grams: parseGrams(s.serving_size),
		per100: {
			kcal,
			protein: num(n['proteins_100g']),
			fat: num(n['fat_100g']),
			carbs: num(n['carbohydrates_100g']),
			nutrients: offNutrients(n)
		}
	};
}

/** Składniki szczegółowe z `nutriments` OFF (podawane w g/100 g — przeliczamy na mg/µg). */
function offNutrients(n: Record<string, unknown>): Nutrients {
	const out: Nutrients = {};
	for (const def of NUTRIENTS) {
		const v = num(n[def.off]);
		if (v != null && v >= 0) out[def.key] = v * def.offScale;
	}
	return out;
}

/** Zamienia produkt OFF na jedzenie z makro przeliczonym na daną porcję (g). */
export function toFood(p: OffProduct, grams?: number): { food: FoodEstimate; per100: Per100 } {
	const q = grams ?? p.serving_grams ?? p.package_grams ?? 100;
	const scale = (v: number | null): number | null =>
		v == null ? null : Math.round((v * q) / 10) / 10;
	const kcal = p.per100.kcal == null ? null : Math.round((p.per100.kcal * q) / 100);
	return {
		food: {
			name: p.name,
			quantity: q,
			unit: 'g',
			calories: kcal,
			protein_g: scale(p.per100.protein),
			fat_g: scale(p.per100.fat),
			carbs_g: scale(p.per100.carbs),
			nutrients: scaleNutrients(p.per100.nutrients, q / 100),
			note: p.brands ? `Marka: ${p.brands}` : null,
			...(p.code ? { ref: { source: 'off' as const, id: p.code } } : {}),
			portions: [
				...(p.serving_grams ? [{ label: 'porcja', grams: p.serving_grams }] : []),
				...(p.package_grams && p.package_grams !== p.serving_grams
					? [{ label: 'całe opakowanie', grams: p.package_grams }]
					: [])
			]
		},
		per100: p.per100
	};
}
