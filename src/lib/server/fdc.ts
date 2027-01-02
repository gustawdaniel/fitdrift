import { db } from './db';
import { pickNutrients, scaleNutrients } from '../nutrients';
import type { FoodEstimate, Per100, Portion } from '../types';

export interface BasicFood {
	fdc_id: number;
	name: string;
	category: string | null;
	per100: Per100;
}

/** Kategorie "podstawowych" produktów — mają pierwszeństwo przed przetworzonymi. */
const BASIC_CATEGORIES = new Set([
	'Fruits and Fruit Juices',
	'Vegetables and Vegetable Products',
	'Poultry Products',
	'Beef Products',
	'Pork Products',
	'Lamb, Veal, and Game Products',
	'Finfish and Shellfish Products',
	'Dairy and Egg Products',
	'Legumes and Legume Products',
	'Cereal Grains and Pasta',
	'Nut and Seed Products'
]);

interface Row {
	fdc_id: number;
	name_en: string;
	name_pl: string | null;
	category: string | null;
	data_type: string;
	kcal: number | null;
	protein: number | null;
	fat: number | null;
	carbs: number | null;
	nutrients: string | null;
}

function hasTable(name: string): boolean {
	return !!db().prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
}

/** Wyszukuje lokalnie w bazie podstawowych produktów (po nazwie EN i PL). */
export function searchBasicFoods(query: string, limit = 10): BasicFood[] {
	const q = query.trim().toLowerCase();
	if (q.length < 2) return [];
	const stem = q.slice(0, 5);
	// Świeża instalacja bez importu USDA (make up / scripts/import-fdc.mjs) — brak tabeli.
	if (!hasTable('basic_foods')) return [];

	const rows = db()
		.prepare(
			'SELECT fdc_id, name_en, name_pl, category, data_type, kcal, protein, fat, carbs, nutrients FROM basic_foods'
		)
		.all() as unknown as Row[];

	const scored: Array<{ r: Row; score: number }> = [];
	for (const r of rows) {
		const en = (r.name_en ?? '').toLowerCase();
		const pl = (r.name_pl ?? '').toLowerCase();
		let score = -1;
		if (en === q || pl === q) score = 0;
		else if (en.startsWith(q) || pl.startsWith(q)) score = 1;
		else if (q.length >= 4 && (en.startsWith(stem) || pl.startsWith(stem))) score = 2;
		else if (en.includes(q) || pl.includes(q)) score = 3;
		else continue;
		scored.push({ r, score });
	}

	scored.sort((a, b) => {
		if (a.score !== b.score) return a.score - b.score;
		const aF = a.r.data_type === 'Foundation' ? 0 : 1;
		const bF = b.r.data_type === 'Foundation' ? 0 : 1;
		if (aF !== bF) return aF - bF;
		const aB = a.r.category && BASIC_CATEGORIES.has(a.r.category) ? 0 : 1;
		const bB = b.r.category && BASIC_CATEGORIES.has(b.r.category) ? 0 : 1;
		return aB - bB;
	});

	return scored.slice(0, limit).map((s) => ({
		fdc_id: s.r.fdc_id,
		name: s.r.name_pl || s.r.name_en,
		category: s.r.category,
		per100: {
			kcal: s.r.kcal,
			protein: s.r.protein,
			fat: s.r.fat,
			carbs: s.r.carbs,
			nutrients: s.r.nutrients ? pickNutrients(JSON.parse(s.r.nutrients)) : undefined
		}
	}));
}

interface PortionRow {
	label_en: string;
	label_pl: string | null;
	amount: number | null;
	grams: number;
}

// Porcje "na sztuki" — domyślne przy wyborze produktu (jabłko = 1 sztuka, nie 100 g)
const PIECE_RE = /^(medium|large|small|extra large|extra small|jumbo|whole|fruit|piece|slice|egg|breast|thigh|drumstick|leg|wing|fillet|patty|link|sausage|roll|bun|bagel|muffin|cookie|bar|stalk|spear|clove|leaf|head|ear|pepper|carrot|tomato|potato|banana|apple|orange)\b/i;
const NON_PIECE_RE = /\b(cup|tbsp|tsp|oz|fl oz|lb|g|ml|package|container|serving)\b/i;

function portionsFor(fdcId: number): Portion[] {
	let rows: PortionRow[] = [];
	try {
		rows = db()
			.prepare('SELECT label_en, label_pl, amount, grams FROM food_portions WHERE fdc_id = ? ORDER BY seq')
			.all(fdcId) as unknown as PortionRow[];
	} catch {
		return []; // tabela porcji jeszcze nie zaimportowana
	}
	const portions = rows.map((r) => {
		const amount = r.amount && r.amount !== 1 ? r.amount : 1;
		// USDA podaje np. "0.5 cup" = 120 g → przeliczamy na 1 jednostkę
		return { label: r.label_pl || r.label_en, grams: Math.round((r.grams / amount) * 10) / 10, en: r.label_en };
	});
	const isPiece = (p: { en: string }) => PIECE_RE.test(p.en) && !NON_PIECE_RE.test(p.en.split('(')[0]);
	// kolejność: średnia sztuka, inne sztuki, reszta
	const rank = (p: { en: string }) => (/^medium\b/i.test(p.en) ? 0 : isPiece(p) ? 1 : 2);
	return portions
		.map((p, i) => ({ p, i }))
		.sort((a, b) => rank(a.p) - rank(b.p) || a.i - b.i)
		.map(({ p }) => (rank(p) < 2 ? { label: p.label, grams: p.grams, piece: true } : { label: p.label, grams: p.grams }));
}

/** Zamienia produkt podstawowy na wynik zgodny z formatem wyszukiwarki. */
export function basicFoodToResult(b: BasicFood): { food: FoodEstimate; per100: Per100 } {
	const portions = portionsFor(b.fdc_id);
	// domyślnie jedna sztuka, jeśli produkt ma porcję "na sztuki"; inaczej 100 g
	const piece = portions.find((p) => p.piece);
	const q = piece ? piece.grams : 100;
	const s = (v: number | null) => (v == null ? null : Math.round((v * q) / 10) / 10);
	return {
		food: {
			name: b.name,
			quantity: q,
			unit: 'g',
			calories: b.per100.kcal != null ? Math.round((b.per100.kcal * q) / 100) : null,
			protein_g: s(b.per100.protein),
			fat_g: s(b.per100.fat),
			carbs_g: s(b.per100.carbs),
			nutrients: scaleNutrients(b.per100.nutrients, q / 100),
			note: b.category ?? null,
			ref: { source: 'usda' as const, id: String(b.fdc_id) },
			portions
		},
		per100: b.per100
	};
}
