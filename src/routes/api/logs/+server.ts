import { json } from '@sveltejs/kit';
import { pickNutrients } from '../../../lib/nutrients';
import { deleteFoodLog, insertFoodLog, isDate, localDate, rescaleFoodLog, setEatenTime, type FoodLogMeta } from '../../../lib/server/db';

export async function POST({ request, locals }) {
	let body: Record<string, unknown>;
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Nieprawidłowy JSON.' }, { status: 400 });
	}

	const name = typeof body.name === 'string' ? body.name.trim() : '';
	const units = typeof body.units === 'string' && body.units ? body.units : 'g';

	if (!name) {
		return json({ error: 'Brak nazwy posiłku.' }, { status: 400 });
	}

	const num = (v: unknown): number | null =>
		typeof v === 'number' && Number.isFinite(v) ? v : null;

	try {
		const result = insertFoodLog(locals.user!.id, {
			name,
			meal: null,
			quantity: num(body.quantity),
			units,
			calories: num(body.calories),
			protein: num(body.protein_g),
			fat: num(body.fat_g),
			carbs: num(body.carbs_g),
			meta: body.meta && typeof body.meta === 'object' ? (body.meta as FoodLogMeta) : null,
			nutrients: pickNutrients(body.nutrients)
		}, isDate(body.date) ? body.date : localDate());
		return json(result, { status: 201 });
	} catch (err) {
		return json(
			{ error: err instanceof Error ? err.message : 'Błąd zapisu' },
			{ status: 500 }
		);
	}
}

export async function DELETE({ url, locals }) {
	const id = Number(url.searchParams.get('id'));
	if (!Number.isInteger(id) || id <= 0) {
		return json({ error: 'Nieprawidłowe id.' }, { status: 400 });
	}
	if (!deleteFoodLog(locals.user!.id, id)) {
		return json({ error: 'Nie znaleziono wpisu.' }, { status: 404 });
	}
	return json({ ok: true });
}

export async function PATCH({ request, locals }) {
	let body: Record<string, unknown>;
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Nieprawidłowy JSON.' }, { status: 400 });
	}
	const id = Number(body.id);
	const quantity = body.quantity;
	if (!Number.isInteger(id) || id <= 0) return json({ error: 'Nieprawidłowe id.' }, { status: 400 });
	// zmiana samej godziny posiłku
	if ('eaten_time' in body) {
		const t = body.eaten_time;
		if (t !== null && (typeof t !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(t))) {
			return json({ error: 'Godzina w formacie GG:MM.' }, { status: 400 });
		}
		if (!setEatenTime(locals.user!.id, id, t)) return json({ error: 'Nie znaleziono wpisu.' }, { status: 404 });
		return json({ ok: true });
	}
	if (typeof quantity !== 'number' || !Number.isFinite(quantity) || quantity <= 0 || quantity > 10000) {
		return json({ error: 'Podaj dodatnią ilość.' }, { status: 400 });
	}
	if (!rescaleFoodLog(locals.user!.id, id, quantity)) {
		return json({ error: 'Nie znaleziono wpisu albo nie ma ilości do przeliczenia.' }, { status: 404 });
	}
	return json({ ok: true });
}
