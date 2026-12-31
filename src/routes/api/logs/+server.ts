import { json } from '@sveltejs/kit';
import { pickNutrients } from '../../../lib/nutrients';
import { deleteFoodLog, insertFoodLog, isDate, localDate, rescaleFoodLog, setEatenTime, type FoodLogMeta } from '../../../lib/server/db';
import { isUserPhotoKey } from '../../../lib/server/s3';

const META_SOURCES = new Set<NonNullable<FoodLogMeta['source']>>(['text', 'photo', 'barcode', 'search', 'manual', 'mcp']);
const CONFIDENCES = new Set(['high', 'medium', 'low']);

const boundedNum = (v: unknown, min: number, max: number): number | null =>
	typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null;

function sanitizeMeta(raw: unknown, userId: number): FoodLogMeta | null {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
	const m = raw as Record<string, unknown>;
	const out: FoodLogMeta = {};
	if (typeof m.source === 'string' && META_SOURCES.has(m.source as NonNullable<FoodLogMeta['source']>)) {
		out.source = m.source as FoodLogMeta['source'];
	}
	if (typeof m.confidence === 'string' && CONFIDENCES.has(m.confidence)) {
		out.confidence = m.confidence;
	}
	if (typeof m.note === 'string' && m.note.trim()) {
		out.note = m.note.trim().slice(0, 1000);
	}
	if (typeof m.brand === 'string' && m.brand.trim()) {
		out.brand = m.brand.trim().slice(0, 200);
	}
	if (typeof m.auto === 'boolean') {
		out.auto = m.auto;
	}
	if (typeof m.photo_key === 'string' && isUserPhotoKey(m.photo_key, userId)) {
		out.photo_key = m.photo_key;
	}
	if (m.portion && typeof m.portion === 'object' && !Array.isArray(m.portion)) {
		const p = m.portion as Record<string, unknown>;
		const label = typeof p.label === 'string' ? p.label.trim().slice(0, 80) : '';
		const grams = boundedNum(p.grams, 0.1, 10000);
		if (label && grams != null) out.portion = { label, grams };
	}
	if (Array.isArray(m.items)) {
		const items = m.items
			.slice(0, 50)
			.map((rawItem) => {
				if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) return null;
				const it = rawItem as Record<string, unknown>;
				const name = typeof it.name === 'string' ? it.name.trim().slice(0, 150) : '';
				if (!name) return null;
				return {
					name,
					grams: boundedNum(it.grams, 0, 100000) ?? 0,
					calories: boundedNum(it.calories, 0, 50000) ?? 0,
					protein_g: boundedNum(it.protein_g, 0, 10000) ?? 0,
					fat_g: boundedNum(it.fat_g, 0, 10000) ?? 0,
					carbs_g: boundedNum(it.carbs_g, 0, 10000) ?? 0
				};
			})
			.filter((it): it is NonNullable<typeof it> => it !== null);
		if (items.length) out.items = items;
	}
	return Object.keys(out).length ? out : null;
}

export async function POST({ request, locals }) {
	let body: Record<string, unknown>;
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Nieprawidłowy JSON.' }, { status: 400 });
	}

	const name = typeof body.name === 'string' ? body.name.trim().slice(0, 300) : '';
	const units = typeof body.units === 'string' && body.units.trim() ? body.units.trim().slice(0, 80) : 'g';

	if (!name) {
		return json({ error: 'Brak nazwy posiłku.' }, { status: 400 });
	}

	const uid = locals.user!.id;
	try {
		const result = insertFoodLog(
			uid,
			{
				name,
				meal: null,
				quantity: boundedNum(body.quantity, 0, 100000),
				units,
				calories: boundedNum(body.calories, 0, 50000),
				protein: boundedNum(body.protein_g, 0, 10000),
				fat: boundedNum(body.fat_g, 0, 10000),
				carbs: boundedNum(body.carbs_g, 0, 10000),
				meta: sanitizeMeta(body.meta, uid),
				nutrients: pickNutrients(body.nutrients)
			},
			isDate(body.date) ? body.date : localDate()
		);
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
