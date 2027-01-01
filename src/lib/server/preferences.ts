import { foodKey, itemFrom, mealTotals, readItem, readPer100, type MealItem, type Product } from '../meal';
import type { FoodEstimate } from '../types';
import { db } from './db';

/**
 * Zapamiętane produkty: „ser żółty” u tej osoby to konkretny ser. Uczymy się tylko z podmiany,
 * którą użytkownik zrobił sam na produkt z bazy, a każdy wpis można zmienić lub skasować w Ustawieniach.
 */
export interface Preference {
	id: number;
	phrase: string;
	product: Product;
	uses: number;
	updated_at: string;
}

const MAX = 300;
type Row = Omit<Preference, 'product'> & { product: string };
const open = (r: Row): Preference => ({ ...r, product: JSON.parse(r.product) as Product });

export function listPreferences(userId: number): Preference[] {
	return (
		db().prepare('SELECT id, phrase, product, uses, updated_at FROM food_preferences WHERE user_id = ? ORDER BY updated_at DESC, id DESC').all(userId) as unknown as Row[]
	).map(open);
}

export function savePreference(userId: number, phrase: string, product: Product): void {
	const key = foodKey(phrase);
	if (!key) return;
	const now = new Date().toISOString();
	db()
		.prepare(
			`INSERT INTO food_preferences (user_id, key, phrase, product, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, key) DO UPDATE SET phrase = excluded.phrase, product = excluded.product, updated_at = excluded.updated_at`
		)
		.run(userId, key, phrase.trim().slice(0, 150), JSON.stringify(product), now, now);
	db()
		.prepare('DELETE FROM food_preferences WHERE user_id = ? AND id NOT IN (SELECT id FROM food_preferences WHERE user_id = ? ORDER BY updated_at DESC, id DESC LIMIT ?)')
		.run(userId, userId, MAX);
}

export function renamePreference(userId: number, id: number, phrase: string): boolean {
	const key = foodKey(phrase);
	if (!key) return false;
	const clash = db().prepare('SELECT 1 FROM food_preferences WHERE user_id = ? AND key = ? AND id != ?').get(userId, key, id);
	if (clash) return false;
	return (
		db()
			.prepare('UPDATE food_preferences SET key = ?, phrase = ?, updated_at = ? WHERE id = ? AND user_id = ?')
			.run(key, phrase.trim().slice(0, 150), new Date().toISOString(), id, userId).changes > 0
	);
}

export function deletePreference(userId: number, id: number): boolean {
	return db().prepare('DELETE FROM food_preferences WHERE id = ? AND user_id = ?').run(id, userId).changes > 0;
}

/**
 * Podmienia w szacunku składniki, których nazwa jest taka sama jak zapamiętana (cała albo przed przecinkiem:
 * „Ser żółty, plastry”). Gramatura z szacunku zostaje. Podobne nazwy nie wystarczą — „ser” to nie „ser biały”.
 */
export function withPreferences(userId: number, food: FoodEstimate): FoodEstimate {
	if (!food.items?.length) return food;
	const prefs = new Map(listPreferences(userId).map((p) => [foodKey(p.phrase), p]));
	if (!prefs.size) return food;
	const used: number[] = [];
	const items = food.items.map((raw, i): MealItem | null => {
		const it = readItem(raw, i);
		if (!it) return null;
		if (!it.per100 && it.grams > 0) {
			const p = (v: number) => Math.round((v / it.grams) * 1e6) / 1e4;
			it.per100 = { kcal: p(it.calories), protein: p(it.protein_g), fat: p(it.fat_g), carbs: p(it.carbs_g) };
		}
		it.source = 'ai';
		const pref = prefs.get(foodKey(it.name)) ?? prefs.get(foodKey(it.name.split(',')[0]));
		if (!pref || !(it.grams > 0)) return it;
		used.push(pref.id);
		return { ...itemFrom(pref.product, it.grams, it.id), was: it.name, preference_id: pref.id, ...(it.error != null ? { error: it.error } : {}) };
	});
	if (!used.length) return food;
	const kept = items.filter((it): it is MealItem => it !== null);
	for (const id of used) db().prepare('UPDATE food_preferences SET uses = uses + 1 WHERE id = ?').run(id);
	const t = mealTotals(kept);
	return { ...food, items: kept, calories: t.kcal, protein_g: t.protein, fat_g: t.fat, carbs_g: t.carbs };
}

/** Produkt przysłany przez klienta albo agenta. */
export function readProduct(raw: unknown): Product | null {
	if (!raw || typeof raw !== 'object') return null;
	const it = readItem(raw, 0);
	if (!it) return null;
	return { name: it.name, source: it.source === 'unknown' ? 'manual' : it.source, ref: it.ref ?? null, brand: it.brand ?? null, per100: readPer100((raw as { per100?: unknown }).per100) };
}
