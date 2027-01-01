import { createHash } from 'node:crypto';
import { applyOps, diffMeals, foodKey, mealTotals, parseMeta, toMeal, type Meal, type MealDiff, type MealItem, type MealOp } from '../meal';
import { NUTRIENT_KEYS } from '../nutrients';
import type { FoodLog } from '../types';
import { db, insertFoodLog, localDate, type FoodLogMeta } from './db';
import { savePreference } from './preferences';

/** Zapis poprawek posiłku: operacje na składnikach, historia zmian i cofanie. Rachunki są w ../meal.ts. */

const COLS = ['date', 'name', 'meal', 'quantity', 'units', 'calories', 'protein', 'fat', 'carbs', 'meta', 'eaten_time', ...NUTRIENT_KEYS] as const;
const MAX_REVISIONS = 50;

export class MealConflict extends Error {}
export class MealNotFound extends Error {
	constructor() {
		super('Nie znaleziono wpisu.');
	}
}

export type Entry = FoodLog & { tag: string };
type Actor = 'user' | 'ai' | 'mcp';

/** Odcisk stanu wpisu: pozwala wykryć, że ktoś zmienił go w międzyczasie (drugi telefon, agent, stary widok). */
const tagOf = (row: Record<string, unknown>) => createHash('sha256').update(JSON.stringify(COLS.map((c) => row[c] ?? null))).digest('hex').slice(0, 16);

export function getEntry(userId: number, id: number, deleted = 0): Entry {
	const row = db()
		.prepare(`SELECT id, ${COLS.join(', ')} FROM food_logs WHERE id = ? AND user_id = ? AND deleted = ?`)
		.get(id, userId, deleted) as unknown as FoodLog | undefined;
	if (!row) throw new MealNotFound();
	return { ...row, tag: tagOf(row as unknown as Record<string, unknown>) };
}

function write(userId: number, id: number, row: Record<string, unknown>) {
	db()
		.prepare(`UPDATE food_logs SET ${COLS.map((c) => `${c} = ?`).join(', ')} WHERE id = ? AND user_id = ?`)
		.run(...COLS.map((c) => (row[c] ?? null) as string | number | null), id, userId);
}

function toRow(meal: Meal, meta: Record<string, unknown>): Record<string, unknown> {
	const t = mealTotals(meal.items);
	return {
		date: meal.date,
		name: meal.name,
		quantity: meal.quantity,
		units: meal.units,
		calories: t.kcal,
		protein: t.protein,
		fat: t.fat,
		carbs: t.carbs,
		eaten_time: meal.eaten_time,
		meta: JSON.stringify({ ...meta, items: meal.items }),
		...Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, t.nutrients[k] ?? null]))
	};
}

export interface PatchResult {
	entry: Entry;
	diff: MealDiff;
	can_undo: boolean;
}

/** Operacje, które zmieniają tylko opis wpisu, nie jego wartości. */
const PLACE = new Set(['set_time', 'set_date', 'rename_meal']);

/** Wywołuj w transakcji (once). `tag` = stan, na podstawie którego powstały operacje. */
export function patchMeal(userId: number, id: number, ops: MealOp[], opts: { tag?: string | null; actor?: Actor } = {}): PatchResult {
	const entry = getEntry(userId, id);
	if (opts.tag && opts.tag !== entry.tag) throw new MealConflict('Ten wpis zmienił się w międzyczasie. Pokazuję aktualną wersję.');
	const before = toMeal(entry);
	const after = applyOps(before, ops);
	if (after.date > localDate()) throw new MealConflict('Nie można przenieść posiłku na przyszły dzień.');
	const meta: Record<string, unknown> = parseMeta(entry.meta);

	let row: Record<string, unknown>;
	if (ops.every((o) => PLACE.has(o.op))) row = { ...entry, name: after.name, date: after.date, eaten_time: after.eaten_time };
	else {
		delete meta.review;
		if (after.items.length !== 1) delete meta.portion;
		else if (after.items[0].portion) meta.portion = after.items[0].portion;
		else delete meta.portion;
		if (after.items.every((it) => it.verified)) meta.verified = true;
		else delete meta.verified;
		// samo potwierdzenie nie przelicza zapisanych sum
		const recalculated = toRow(after, meta);
		row = ops.every((o) => o.op === 'verify' || o.op === 'rename') ? { ...entry, meta: recalculated.meta } : { ...entry, ...recalculated };
	}
	write(userId, id, row);

	for (const o of ops) {
		if (o.op !== 'replace' || (opts.actor ?? 'user') !== 'user' || !o.product.ref) continue;
		const old = before.items.find((it) => it.id === o.item);
		const phrase = old && (old.source === 'ai' ? old.name : old.was);
		if (phrase) savePreference(userId, phrase, o.product);
	}

	const saved = getEntry(userId, id);
	const d = db();
	d.prepare('INSERT INTO meal_revisions (user_id, log_id, actor, ops, before, after_tag, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
		userId,
		id,
		opts.actor ?? 'user',
		JSON.stringify(ops),
		JSON.stringify(Object.fromEntries(COLS.map((c) => [c, (entry as unknown as Record<string, unknown>)[c] ?? null]))),
		saved.tag,
		new Date().toISOString()
	);
	d.prepare('DELETE FROM meal_revisions WHERE log_id = ? AND id NOT IN (SELECT id FROM meal_revisions WHERE log_id = ? ORDER BY id DESC LIMIT ?)').run(id, id, MAX_REVISIONS);
	return { entry: saved, diff: diffMeals(before, toMeal(saved)), can_undo: true };
}

const lastRevision = (userId: number, id: number) =>
	db().prepare('SELECT id, before, after_tag FROM meal_revisions WHERE log_id = ? AND user_id = ? AND undone = 0 ORDER BY id DESC LIMIT 1').get(id, userId) as
		| { id: number; before: string; after_tag: string }
		| undefined;

export const canUndo = (userId: number, entry: Entry) => lastRevision(userId, entry.id)?.after_tag === entry.tag;

/** Przywraca dokładny stan sprzed ostatniej poprawki. Zmiana zrobiona później nie zostanie nadpisana. */
export function undoMeal(userId: number, id: number): PatchResult {
	const entry = getEntry(userId, id);
	const rev = lastRevision(userId, id);
	if (!rev) throw new MealConflict('Nie ma czego cofnąć.');
	if (rev.after_tag !== entry.tag) throw new MealConflict('Wpis zmienił się od tej poprawki, więc nie da się jej cofnąć.');
	write(userId, id, JSON.parse(rev.before));
	db().prepare('UPDATE meal_revisions SET undone = 1 WHERE id = ?').run(rev.id);
	const saved = getEntry(userId, id);
	return { entry: saved, diff: diffMeals(toMeal(entry), toMeal(saved)), can_undo: canUndo(userId, saved) };
}

export function restoreMeal(userId: number, id: number): Entry {
	if (!db().prepare('UPDATE food_logs SET deleted = 0 WHERE id = ? AND user_id = ? AND deleted = 1').run(id, userId).changes) throw new MealNotFound();
	return getEntry(userId, id);
}

/** Nowy wpis ze składników (wyszukiwarka, kod, przepis). */
export function createMeal(userId: number, m: { name?: string; items: MealItem[]; date: string; eaten_time?: string | null; source: FoodLogMeta['source'] }): Entry {
	const draft: Meal = { name: m.name || m.items.map((it) => it.name).join(', ').slice(0, 300), date: m.date, eaten_time: m.eaten_time ?? null, quantity: null, units: 'g', items: m.items };
	// dokładamy ilość wpisu tymi samymi regułami co przy poprawkach
	const meal = m.items.every((it) => it.grams > 0) ? applyOps(draft, [{ op: 'set_quantity', item: m.items[0].id, grams: m.items[0].grams }]) : draft;
	const t = mealTotals(meal.items);
	const meta: FoodLogMeta = { source: m.source, items: meal.items };
	if (meal.items.length === 1 && meal.items[0].portion) meta.portion = meal.items[0].portion;
	const { id } = insertFoodLog(
		userId,
		{ name: meal.name, meal: null, quantity: meal.quantity, units: meal.units ?? 'g', calories: t.kcal, protein: t.protein, fat: t.fat, carbs: t.carbs, nutrients: t.nutrients, meta, eaten_time: m.eaten_time },
		m.date
	);
	return getEntry(userId, id);
}

/** Kopia wpisu na inny dzień lub godzinę. Zdjęcie i znacznik sprawdzenia zostają przy oryginale. */
export function copyMeal(userId: number, id: number, date: string, eaten_time: string | null | undefined): Entry {
	const src = getEntry(userId, id);
	const { photo_key: _photo, review: _review, auto: _auto, ...meta } = parseMeta(src.meta);
	const res = insertFoodLog(
		userId,
		{
			name: src.name,
			meal: src.meal,
			quantity: src.quantity,
			units: src.units ?? 'g',
			calories: src.calories,
			protein: src.protein,
			fat: src.fat,
			carbs: src.carbs,
			nutrients: Object.fromEntries(NUTRIENT_KEYS.filter((k) => src[k] != null).map((k) => [k, src[k]!])),
			meta: meta as FoodLogMeta,
			eaten_time
		},
		date
	);
	return getEntry(userId, res.id);
}

export interface UsualMeal {
	id: number;
	name: string;
	calories: number | null;
	quantity: number | null;
	units: string | null;
	times: number;
	last: string;
}

/** Posiłki do powtórzenia: ostatnie i najczęstsze z 90 dni. Ta sama nazwa liczy się raz, z najnowszymi wartościami. */
export function usualMeals(userId: number, query = '', limit = 12): { recent: UsualMeal[]; frequent: UsualMeal[] } {
	const from = new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10);
	const rows = db()
		.prepare(
			`SELECT id, name, calories, quantity, units, date FROM food_logs
       WHERE user_id = ? AND deleted = 0 AND date >= ? ORDER BY date DESC, COALESCE(eaten_time, '') DESC, id DESC`
		)
		.all(userId, from) as unknown as (Omit<UsualMeal, 'times' | 'last'> & { date: string })[];
	const q = foodKey(query);
	const by = new Map<string, UsualMeal>();
	for (const { date, ...r } of rows) {
		const key = foodKey(r.name) || r.name;
		if (q && !key.includes(q)) continue;
		const seen = by.get(key);
		if (seen) seen.times++;
		else by.set(key, { ...r, times: 1, last: date });
	}
	const all = [...by.values()];
	return { recent: all.slice(0, limit), frequent: all.filter((m) => m.times > 1).sort((a, b) => b.times - a.times).slice(0, limit) };
}
