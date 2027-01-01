import { json } from '@sveltejs/kit';
import { MealPatchError, readPer100, readPortion, type MealOp } from '../meal';
import { NoCorrectionError } from './corrections';
import { canUndo, getEntry, MealConflict, MealNotFound } from './meals';
import { readProduct } from './preferences';

/** Wspólne dla tras /api/meals: odczyt id i operacji, mapowanie błędów na statusy. */

export function mealId(params: { id?: string }): number {
	const id = Number(params.id);
	if (!Number.isInteger(id) || id <= 0) throw new MealPatchError('Nieprawidłowe id.');
	return id;
}

export async function body(request: Request): Promise<Record<string, unknown>> {
	const b = await request.json().catch(() => null);
	if (!b || typeof b !== 'object' || Array.isArray(b)) throw new MealPatchError('Nieprawidłowy JSON.');
	return b as Record<string, unknown>;
}

/** Przy konflikcie klient dostaje od razu aktualny wpis, żeby pokazać go zamiast samego błędu. */
export async function answer(uid: number, id: number | null, run: () => unknown | Promise<unknown>, status = 200): Promise<Response> {
	try {
		return json(await run(), { status });
	} catch (err) {
		if (err instanceof MealConflict) {
			let now = {};
			try {
				if (id) {
					const entry = getEntry(uid, id);
					now = { entry, can_undo: canUndo(uid, entry) };
				}
			} catch {
				// wpis usunięty w międzyczasie
			}
			return json({ error: err.message, code: 'conflict', ...now }, { status: 409 });
		}
		if (err instanceof MealNotFound) return json({ error: err.message, code: 'not_found' }, { status: 404 });
		if (err instanceof NoCorrectionError) return json({ error: err.message, code: 'not_understood' }, { status: 422 });
		if (err instanceof MealPatchError) return json({ error: err.message, code: 'invalid' }, { status: 400 });
		throw err;
	}
}

export function readOps(raw: unknown): MealOp[] {
	if (!Array.isArray(raw) || !raw.length || raw.length > 50) throw new MealPatchError('Podaj od 1 do 50 operacji.');
	return raw.map((r): MealOp => {
		const o = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
		const item = typeof o.item === 'string' ? o.item : '';
		const need = (): string => {
			if (!item) throw new MealPatchError('Operacja bez składnika.');
			return item;
		};
		const product = () => {
			const p = readProduct(o.product);
			if (!p) throw new MealPatchError('Operacja bez produktu.');
			return p;
		};
		switch (o.op) {
			case 'set_quantity':
				return { op: o.op, item: need(), grams: o.grams as number };
			case 'set_portion':
				return { op: o.op, item: need(), portion: readPortion(o.portion), ...(o.amount != null ? { amount: o.amount as number } : {}) };
			case 'replace':
				return { op: o.op, item: need(), product: product(), ...(o.grams != null ? { grams: o.grams as number } : {}) };
			case 'add':
				return { op: o.op, product: product(), grams: o.grams as number };
			case 'remove':
				return { op: o.op, item: need() };
			case 'rename':
				return { op: o.op, item: need(), name: String(o.name ?? '') };
			case 'set_values':
				return { op: o.op, item: need(), per100: readPer100(o.per100) };
			case 'verify':
				return { op: o.op, ...(item ? { item } : {}) };
			case 'scale':
				return { op: o.op, factor: o.factor as number };
			case 'rename_meal':
				return { op: o.op, name: String(o.name ?? '') };
			case 'set_time':
				return { op: o.op, time: o.time === null ? null : String(o.time ?? '') };
			case 'set_date':
				return { op: o.op, date: String(o.date ?? '') };
			default:
				throw new MealPatchError('Nieznana operacja.');
		}
	});
}
