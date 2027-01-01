/**
 * Posiłek jako lista edytowalnych składników. Czyste funkcje (serwer, interfejs i testy liczą tak samo).
 *
 * - Składnik trzyma wartości NA 100 g (`per100`); kcal i makro dla porcji zawsze z nich wynikają,
 *   więc kolejne zmiany ilości nie kumulują zaokrągleń.
 * - Pola `name/grams/calories/protein_g/fat_g/carbs_g` zostają w dotychczasowym kształcie (`meta.items`),
 *   dlatego starsze wpisy i widoki działają bez migracji danych.
 * - Poprawki to lista operacji (`MealOp`). Składnik, którego operacja nie wymienia, nie zmienia się wcale.
 */
import { NUTRIENT_KEYS, pickNutrients, scaleNutrients, type NutrientKey, type Nutrients } from './nutrients';
import type { Per100, Portion } from './types';

export const ITEM_SOURCES = ['ai', 'usda', 'off', 'recipe', 'manual', 'unknown'] as const;
export type ItemSource = (typeof ITEM_SOURCES)[number];

/** Typowy błąd kcal, gdy znamy ilość: etykieta konkretnego produktu albo średnia z bazy czy tabel. */
export const knownError = (source: ItemSource) => (source === 'off' ? 0.07 : 0.1);

export interface MealItem {
	id: string;
	name: string;
	/** 0 = gramatura nieznana; wtedy wartości poniżej dotyczą całego składnika */
	grams: number;
	calories: number;
	protein_g: number;
	fat_g: number;
	carbs_g: number;
	per100?: Per100;
	/** mikroskładniki całego składnika, gdy gramatura jest nieznana */
	nutrients?: Nutrients;
	/** jednostka, w której użytkownik podaje ilość (np. plaster = 20 g) */
	portion?: { label: string; grams: number };
	source: ItemSource;
	/** produkt w bazie źródła: fdc_id, kod kreskowy, id przepisu */
	ref?: string;
	brand?: string;
	confidence?: 'high' | 'medium' | 'low';
	/** typowy błąd kcal jako ułamek, np. 0.25 = ±25% */
	error?: number;
	/** wartości potwierdzone lub wpisane przez użytkownika */
	verified?: boolean;
	/** nazwa z szacunku, zanim użytkownik albo jego zapamiętany wybór podmienił produkt */
	was?: string;
	/** podmienione automatycznie z zapamiętanych produktów */
	preference_id?: number;
}

export interface Product {
	name: string;
	brand?: string | null;
	source: ItemSource;
	ref?: string | null;
	per100: Per100;
	portions?: Portion[];
}

export interface Meal {
	name: string;
	date: string;
	eaten_time: string | null;
	quantity: number | null;
	units: string | null;
	items: MealItem[];
}

export type MealOp =
	/** `rough`: ilość dobrał model, a nie podał jej człowiek, więc niepewność zostaje */
	| { op: 'set_quantity'; item: string; grams: number; rough?: boolean }
	| { op: 'set_portion'; item: string; portion: { label: string; grams: number } | null; amount?: number }
	| { op: 'replace'; item: string; product: Product; grams?: number; rough?: boolean }
	| { op: 'add'; product: Product; grams: number; id?: string; rough?: boolean }
	| { op: 'remove'; item: string }
	| { op: 'rename'; item: string; name: string }
	| { op: 'set_values'; item: string; per100: Per100 }
	| { op: 'verify'; item?: string }
	| { op: 'scale'; factor: number }
	| { op: 'rename_meal'; name: string }
	| { op: 'set_time'; time: string | null }
	| { op: 'set_date'; date: string };

export interface Totals {
	kcal: number | null;
	protein: number | null;
	fat: number | null;
	carbs: number | null;
	nutrients: Nutrients;
	/** co najmniej jeden składnik nie ma kcal */
	incomplete: boolean;
}

export class MealPatchError extends Error {}

const MACROS = ['kcal', 'protein', 'fat', 'carbs'] as const;
type Macro = (typeof MACROS)[number];
const r1 = (v: number) => Math.round(v * 10) / 10;
const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
const finite = (v: unknown, max = 100_000): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : null);

/** Niezaokrąglone wartości składnika dla jego gramatury; null = nieznane (to nie zero). */
function exact(it: MealItem): Record<Macro, number | null> & { nutrients: Nutrients } {
	if (it.grams > 0 && it.per100) {
		const k = it.grams / 100;
		const p = it.per100;
		const m = (v: number | null) => (v == null ? null : v * k);
		const nutrients: Nutrients = {};
		for (const key of NUTRIENT_KEYS) if (p.nutrients?.[key] != null) nutrients[key] = p.nutrients[key]! * k;
		return { kcal: m(p.kcal), protein: m(p.protein), fat: m(p.fat), carbs: m(p.carbs), nutrients };
	}
	return { kcal: it.calories, protein: it.protein_g, fat: it.fat_g, carbs: it.carbs_g, nutrients: it.nutrients ?? {} };
}

/** Przepisuje wartości wyświetlane z podstawy na 100 g. */
function derive(it: MealItem): MealItem {
	if (!(it.grams > 0 && it.per100)) return it;
	const v = exact(it);
	return { ...it, calories: r1(v.kcal ?? 0), protein_g: r1(v.protein ?? 0), fat_g: r1(v.fat ?? 0), carbs_g: r1(v.carbs ?? 0) };
}

export function mealTotals(items: MealItem[]): Totals {
	const sums: Record<Macro, number | null> = { kcal: null, protein: null, fat: null, carbs: null };
	const nutrients: Nutrients = {};
	let incomplete = items.length === 0;
	for (const it of items) {
		const v = exact(it);
		if (v.kcal == null) incomplete = true;
		for (const m of MACROS) if (v[m] != null) sums[m] = (sums[m] ?? 0) + v[m]!;
		for (const k of NUTRIENT_KEYS) if (v.nutrients[k] != null) nutrients[k] = (nutrients[k] ?? 0) + v.nutrients[k]!;
	}
	const r = (v: number | null) => (v == null ? null : r1(v));
	return {
		kcal: sums.kcal == null ? null : Math.round(sums.kcal),
		protein: r(sums.protein),
		fat: r(sums.fat),
		carbs: r(sums.carbs),
		nutrients: scaleNutrients(nutrients, 1),
		incomplete
	};
}

/** Czym rozdzielać mikroskładnik całego posiłku między składniki, gdy znamy tylko sumę. */
const SHARE_BY: Partial<Record<NutrientKey, 'carbs' | 'fat'>> = { sugars: 'carbs', fiber: 'carbs', sat_fat: 'fat', mono_fat: 'fat', poly_fat: 'fat' };

/**
 * Model podaje mikroskładniki dla całego posiłku. Resztę, której nie tłumaczą składniki z własnymi danymi,
 * dzielimy proporcjonalnie (cukry i błonnik wg węgli, kwasy tłuszczowe wg tłuszczu, reszta wg gramatury).
 * Suma się nie zmienia, a usunięcie lub podmiana jednego składnika zmienia wynik w przewidywalny sposób.
 */
function shareNutrients(items: MealItem[], total: Nutrients): MealItem[] {
	const out = items.map((it) => ({ ...it, per100: it.per100 && { ...it.per100, nutrients: { ...it.per100.nutrients } }, nutrients: it.nutrients && { ...it.nutrients } }));
	for (const key of NUTRIENT_KEYS) {
		if (total[key] == null) continue;
		const known = out.map((it) => exact(it).nutrients[key] ?? null);
		const sum = known.reduce<number>((s, v) => s + (v ?? 0), 0);
		const open = out.filter((_, i) => known[i] == null);
		const put = (it: (typeof out)[number], amount: number) => {
			if (it.grams > 0 && it.per100) it.per100.nutrients![key] = r4((amount / it.grams) * 100);
			else it.nutrients = { ...it.nutrients, [key]: r4(amount) };
		};
		if (!open.length) {
			// stary widok przeskalował wpis, a składniki o tym nie wiedzą
			if (sum > 0 && Math.abs(sum - total[key]!) > Math.max(0.15, total[key]! * 0.02)) out.forEach((it, i) => put(it, (known[i]! * total[key]!) / sum));
			continue;
		}
		const rest = Math.max(0, total[key]! - sum);
		const by = SHARE_BY[key];
		const weigh = (f: (it: MealItem) => number) => open.map(f);
		let w = by ? weigh((it) => exact(it)[by] ?? 0) : weigh((it) => it.grams);
		if (!w.some((x) => x > 0)) w = weigh((it) => it.grams);
		if (!w.some((x) => x > 0)) w = weigh(() => 1);
		const all = w.reduce((a, b) => a + b, 0);
		open.forEach((it, i) => put(it, (rest * w[i]) / all));
	}
	return out;
}

const SOURCE_OF: Record<string, ItemSource> = { text: 'ai', photo: 'ai', barcode: 'off', manual: 'manual' };

export interface EntryLike {
	name: string;
	date: string;
	eaten_time: string | null;
	quantity: number | null;
	units: string | null;
	calories: number | null;
	protein: number | null;
	fat: number | null;
	carbs: number | null;
	meta: string | null;
}

export interface EntryMeta {
	source?: string;
	confidence?: 'high' | 'medium' | 'low';
	note?: string | null;
	brand?: string | null;
	portion?: { label: string; grams: number };
	items?: Partial<MealItem>[];
	auto?: boolean;
	review?: boolean;
	verified?: boolean;
	photo_key?: string | null;
	[key: string]: unknown;
}

export function parseMeta(meta: string | null | undefined): EntryMeta {
	try {
		const m = meta ? JSON.parse(meta) : null;
		return m && typeof m === 'object' && !Array.isArray(m) ? m : {};
	} catch {
		return {};
	}
}

/** Składnik z niezaufanego źródła (przeglądarka, zapisany JSON). null = nie da się go użyć. */
export function readItem(raw: unknown, i: number): MealItem | null {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
	const o = raw as Record<string, unknown>;
	const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
	const name = text(o.name, 150);
	if (!name) return null;
	const it: MealItem = {
		id: text(o.id, 40) ?? `i${i + 1}`,
		name,
		grams: finite(o.grams) ?? 0,
		calories: finite(o.calories, 50_000) ?? 0,
		protein_g: finite(o.protein_g, 10_000) ?? 0,
		fat_g: finite(o.fat_g, 10_000) ?? 0,
		carbs_g: finite(o.carbs_g, 10_000) ?? 0,
		source: ITEM_SOURCES.includes(o.source as ItemSource) ? (o.source as ItemSource) : 'unknown'
	};
	if (o.per100) it.per100 = readPer100(o.per100);
	const n = pickNutrients(o.nutrients);
	if (Object.keys(n).length) it.nutrients = n;
	const portion = readPortion(o.portion);
	if (portion) it.portion = portion;
	for (const k of ['ref', 'brand', 'was'] as const) {
		const v = text(o[k], 150);
		if (v) it[k] = v;
	}
	if (o.confidence === 'high' || o.confidence === 'medium' || o.confidence === 'low') it.confidence = o.confidence;
	const error = finite(o.error, 1);
	if (error != null) it.error = error;
	if (o.verified === true) it.verified = true;
	if (Number.isInteger(o.preference_id)) it.preference_id = o.preference_id as number;
	return it;
}

export function readPer100(raw: unknown): Per100 {
	const p = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
	const out: Per100 = { kcal: finite(p.kcal, 1000), protein: finite(p.protein, 100), fat: finite(p.fat, 100), carbs: finite(p.carbs, 100) };
	const n = pickNutrients(p.nutrients);
	if (Object.keys(n).length) out.nutrients = n;
	return out;
}

export function readPortion(raw: unknown): { label: string; grams: number } | null {
	const p = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
	const grams = finite(p.grams, 10_000);
	return typeof p.label === 'string' && p.label.trim() && grams ? { label: p.label.trim().slice(0, 80), grams } : null;
}

/** Wpis z bazy → posiłek ze składnikami. Działa też dla wpisów sprzed tej wersji, które nie mają `items`. */
export function toMeal(e: EntryLike & Partial<Record<NutrientKey, number | null>>): Meal {
	const meta = parseMeta(e.meta);
	const fallback = SOURCE_OF[meta.source ?? ''] ?? (meta.source === 'mcp' && meta.confidence ? 'ai' : 'unknown');
	const seen = new Set<string>();
	let items = (Array.isArray(meta.items) ? meta.items : [])
		.map((raw, i) => {
			const it = readItem(raw, i);
			if (!it) return null;
			while (seen.has(it.id)) it.id += '_';
			seen.add(it.id);
			if (it.source === 'unknown') it.source = fallback;
			if (it.source === 'ai' && !it.confidence) it.confidence = meta.confidence;
			return it;
		})
		.filter((it): it is MealItem => it !== null);

	const row: Record<Macro, number | null> = { kcal: e.calories, protein: e.protein, fat: e.fat, carbs: e.carbs };
	if (!items.length) {
		const weighed = e.quantity != null && e.quantity > 0;
		const portion = readPortion(meta.portion) ?? undefined;
		const grams = !weighed ? 0 : portion ? r1(e.quantity! * portion.grams) : /^(g|ml)$/i.test(e.units?.trim() ?? '') ? e.quantity! : 0;
		const it: MealItem = { id: 'i1', name: e.name, grams, calories: e.calories ?? 0, protein_g: e.protein ?? 0, fat_g: e.fat ?? 0, carbs_g: e.carbs ?? 0, source: fallback };
		if (grams > 0) {
			const p = (v: number | null) => (v == null ? null : r4((v / grams) * 100));
			it.per100 = { kcal: p(row.kcal), protein: p(row.protein), fat: p(row.fat), carbs: p(row.carbs) };
		}
		if (portion) it.portion = portion;
		if (meta.brand) it.brand = meta.brand;
		if (meta.confidence) it.confidence = meta.confidence;
		items = [it];
	} else {
		items = items.map((it) => {
			if (it.per100 || !(it.grams > 0)) return it;
			const p = (v: number) => r4((v / it.grams) * 100);
			return { ...it, per100: { kcal: p(it.calories), protein: p(it.protein_g), fat: p(it.fat_g), carbs: p(it.carbs_g) } };
		});
		// suma wpisu rozstrzyga: różnica większa niż zaokrąglenia oznacza zmianę zrobioną poza składnikami
		const sum = mealTotals(items);
		const k = Object.fromEntries(
			MACROS.map((m) => {
				const [a, b] = [sum[m], row[m]];
				return [m, a && b != null && Math.abs(a - b) > Math.max(1, b * 0.02) ? b / a : 1];
			})
		) as Record<Macro, number>;
		if (MACROS.some((m) => k[m] !== 1)) {
			items = items.map((it) => {
				const p = it.per100;
				const m = (v: number | null, f: number) => (v == null ? null : r4(v * f));
				return derive({
					...it,
					calories: r1(it.calories * k.kcal),
					protein_g: r1(it.protein_g * k.protein),
					fat_g: r1(it.fat_g * k.fat),
					carbs_g: r1(it.carbs_g * k.carbs),
					per100: p && { ...p, kcal: m(p.kcal, k.kcal), protein: m(p.protein, k.protein), fat: m(p.fat, k.fat), carbs: m(p.carbs, k.carbs) }
				});
			});
		}
	}
	return { name: e.name, date: e.date, eaten_time: e.eaten_time, quantity: e.quantity, units: e.units, items: shareNutrients(items, pickNutrients(e)) };
}

export function itemFrom(product: Product, grams: number, id: string): MealItem {
	return derive({
		id,
		name: product.name,
		grams,
		calories: 0,
		protein_g: 0,
		fat_g: 0,
		carbs_g: 0,
		per100: product.per100,
		source: product.source,
		...(product.ref ? { ref: product.ref } : {}),
		...(product.brand ? { brand: product.brand } : {})
	});
}

/**
 * Szacunek bez własnych mikroskładników (np. „majonez był light”) dziedziczy je po starym składniku,
 * przeliczone do nowej ilości węgli i tłuszczu. Dane z bazy produktów zostają takie, jakie są.
 */
function inheritNutrients(old: MealItem, product: Product): Product {
	if (product.source !== 'ai' || product.per100.nutrients || !old.per100?.nutrients) return product;
	const nutrients: Nutrients = {};
	for (const key of NUTRIENT_KEYS) {
		const v = old.per100.nutrients[key];
		if (v == null) continue;
		const by = SHARE_BY[key];
		const [a, b] = by ? [old.per100[by], product.per100[by]] : [1, 1];
		nutrients[key] = by ? (a && b != null ? r4((v * b) / a) : r4(Math.min(v, b ?? v))) : v;
	}
	return { ...product, per100: { ...product.per100, nutrients } };
}

const positive = (v: number, what: string, max = 10_000) => {
	if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0 || v > max) throw new MealPatchError(`${what}: podaj liczbę od 0 do ${max}.`);
	return v;
};

/** Stosuje operacje po kolei. Wszystko albo nic: błąd w jednej nie zmienia posiłku. */
export function applyOps(meal: Meal, ops: MealOp[]): Meal {
	let out: Meal = { ...meal, items: [...meal.items] };
	let touched = false;
	const at = (id: string) => {
		const i = out.items.findIndex((it) => it.id === id);
		if (i < 0) throw new MealPatchError('Tego składnika już nie ma w posiłku.');
		return i;
	};
	const freshId = () => {
		let n = out.items.length + 1;
		while (out.items.some((it) => it.id === `i${n}`) || meal.items.some((it) => it.id === `i${n}`)) n++;
		return `i${n}`;
	};
	const weigh = (it: MealItem, grams: number): MealItem => {
		if (it.per100) return derive({ ...it, grams });
		const p = (v: number) => r4((v / grams) * 100);
		const nutrients: Nutrients = {};
		for (const k of NUTRIENT_KEYS) if (it.nutrients?.[k] != null) nutrients[k] = p(it.nutrients[k]!);
		const { nutrients: _gone, ...rest } = it;
		return { ...rest, grams, per100: { kcal: p(it.calories), protein: p(it.protein_g), fat: p(it.fat_g), carbs: p(it.carbs_g), nutrients } };
	};
	const known = (it: MealItem, rough?: boolean): MealItem => (rough ? it : { ...it, error: knownError(it.source) });
	for (const o of ops) {
		switch (o.op) {
			case 'set_quantity': {
				const i = at(o.item);
				out.items[i] = known(weigh(out.items[i], r1(positive(o.grams, 'Ilość'))), o.rough);
				touched = true;
				break;
			}
			case 'set_portion': {
				const i = at(o.item);
				const { portion: _old, ...rest } = out.items[i];
				out.items[i] = o.portion ? { ...rest, portion: o.portion } : rest;
				if (o.portion && o.amount != null) out.items[i] = known(weigh(out.items[i], r1(positive(o.amount * positive(o.portion.grams, 'Porcja'), 'Ilość'))));
				touched = true;
				break;
			}
			case 'replace': {
				const i = at(o.item);
				const old = out.items[i];
				const grams = o.grams != null ? r1(positive(o.grams, 'Ilość')) : old.grams;
				if (!(grams > 0)) throw new MealPatchError('Podaj ilość w gramach dla nowego produktu.');
				const next = itemFrom(inheritNutrients(old, o.product), grams, old.id);
				if (old.source === 'ai') next.was = old.was ?? old.name;
				if (o.product.source === 'ai') next.confidence = 'medium';
				if (old.error != null) next.error = old.error;
				out.items[i] = o.grams != null ? known(next, o.rough) : next;
				touched = true;
				break;
			}
			case 'add':
				if (out.items.length >= 50) throw new MealPatchError('Posiłek może mieć najwyżej 50 składników.');
				out.items.push(known(itemFrom(o.product, r1(positive(o.grams, 'Ilość')), freshId()), o.rough));
				touched = true;
				break;
			case 'remove':
				if (out.items.length === 1) throw new MealPatchError('To ostatni składnik. Usuń cały wpis.');
				out.items.splice(at(o.item), 1);
				touched = true;
				break;
			case 'rename': {
				const name = o.name.trim().slice(0, 150);
				if (!name) throw new MealPatchError('Brak nazwy składnika.');
				const i = at(o.item);
				out.items[i] = { ...out.items[i], name };
				break;
			}
			case 'set_values': {
				const i = at(o.item);
				const { confidence: _c, ref: _r, ...old } = out.items[i];
				if (!(old.grams > 0)) throw new MealPatchError('Najpierw podaj gramaturę składnika.');
				out.items[i] = derive({ ...old, source: 'manual', verified: true, per100: { ...o.per100, nutrients: o.per100.nutrients ?? old.per100?.nutrients } });
				touched = true;
				break;
			}
			case 'verify':
				out.items = out.items.map((it) => (o.item == null || it.id === o.item ? { ...it, verified: true } : it));
				if (o.item != null) at(o.item);
				break;
			case 'scale': {
				const k = positive(o.factor, 'Mnożnik', 100);
				out.items = out.items.map((it) =>
					it.grams > 0
						? derive({ ...it, grams: r1(it.grams * k) })
						: { ...it, calories: r1(it.calories * k), protein_g: r1(it.protein_g * k), fat_g: r1(it.fat_g * k), carbs_g: r1(it.carbs_g * k), nutrients: scaleNutrients(it.nutrients, k) }
				);
				if (out.quantity != null) out.quantity = Math.round(out.quantity * k * 100) / 100;
				touched = true;
				break;
			}
			case 'rename_meal': {
				const name = o.name.trim().slice(0, 300);
				if (!name) throw new MealPatchError('Brak nazwy posiłku.');
				out = { ...out, name };
				break;
			}
			case 'set_time':
				if (o.time !== null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(o.time)) throw new MealPatchError('Godzina w formacie GG:MM.');
				out = { ...out, eaten_time: o.time };
				break;
			case 'set_date':
				if (!/^\d{4}-\d{2}-\d{2}$/.test(o.date)) throw new MealPatchError('Data w formacie RRRR-MM-DD.');
				out = { ...out, date: o.date };
				break;
			default:
				throw new MealPatchError('Nieznana operacja.');
		}
	}
	// ilość wpisu wynika ze składników, o ile każdy ma gramaturę
	if (touched && out.items.every((it) => it.grams > 0)) {
		const only = out.items.length === 1 ? out.items[0] : null;
		if (only?.portion) {
			out.quantity = Math.round((only.grams / only.portion.grams) * 100) / 100;
			out.units = `${only.portion.label} (${Math.round(only.grams)} g)`;
		} else {
			out.quantity = r1(out.items.reduce((s, it) => s + it.grams, 0));
			out.units = 'g';
		}
	}
	return out;
}

/** Co się zmieniło, składnik po składniku — do krótkiego podsumowania przed/po. */
export interface MealDiff {
	before: { kcal: number | null; protein: number | null; fat: number | null; carbs: number | null };
	after: { kcal: number | null; protein: number | null; fat: number | null; carbs: number | null };
	items: { kind: 'added' | 'removed' | 'changed'; name: string; was?: string; grams: [number, number]; kcal: [number, number] }[];
}

export function diffMeals(a: Meal, b: Meal): MealDiff {
	const pick = ({ kcal, protein, fat, carbs }: Totals) => ({ kcal, protein, fat, carbs });
	const items: MealDiff['items'] = [];
	for (const x of a.items) {
		const y = b.items.find((it) => it.id === x.id);
		if (!y) items.push({ kind: 'removed', name: x.name, grams: [x.grams, 0], kcal: [x.calories, 0] });
		else if (x.name !== y.name || x.grams !== y.grams || x.calories !== y.calories)
			items.push({ kind: 'changed', name: y.name, ...(x.name !== y.name ? { was: x.name } : {}), grams: [x.grams, y.grams], kcal: [x.calories, y.calories] });
	}
	for (const y of b.items) if (!a.items.some((it) => it.id === y.id)) items.push({ kind: 'added', name: y.name, grams: [0, y.grams], kcal: [0, y.calories] });
	return { before: pick(mealTotals(a.items)), after: pick(mealTotals(b.items)), items };
}

export type EntryState = 'estimated' | 'verified' | 'incomplete' | 'logged';

/** Stan wpisu w dzienniku. 'logged' = dane z bazy produktów lub importu, bez szacunku AI. */
export function entryState(e: { calories: number | null; meta: string | null }): EntryState {
	if (e.calories == null) return 'incomplete';
	const m = parseMeta(e.meta);
	const items = Array.isArray(m.items) ? m.items : [];
	if (m.verified || (items.length && items.every((it) => it.verified))) return 'verified';
	const known = (it: Partial<MealItem>) => it.source && it.source !== 'unknown';
	const guessed = m.source === 'text' || m.source === 'photo' || (m.source === 'mcp' && !!m.confidence);
	if (items.some(known) ? items.some((it) => (it.source === 'ai' || (!known(it) && guessed)) && !it.verified) : guessed) return 'estimated';
	return 'logged';
}

/** Porównywanie nazw: bez wielkości liter, polskich znaków i interpunkcji. */
export function foodKey(name: string): string {
	return name
		.toLowerCase()
		.replace(/ł/g, 'l')
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/[^a-z0-9%]+/g, ' ')
		.trim();
}
