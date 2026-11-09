import { json } from '@sveltejs/kit';
import { deleteWeight, isDate, localDate, upsertWeight } from '../../../lib/server/db';

export async function POST({ request, locals }) {
	let body: Record<string, unknown>;
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Nieprawidłowy JSON.' }, { status: 400 });
	}

	const weight = typeof body.weight === 'number' ? body.weight : NaN;
	if (!Number.isFinite(weight) || weight < 20 || weight > 400) {
		return json({ error: 'Podaj wagę w kg (20–400).' }, { status: 400 });
	}
	const date = isDate(body.date) ? body.date : localDate();
	upsertWeight(locals.user!.id, date, Math.round(weight * 10) / 10);
	return json({ date, weight }, { status: 201 });
}

export async function DELETE({ url, locals }) {
	const date = url.searchParams.get('date');
	if (!isDate(date)) {
		return json({ error: 'Nieprawidłowa data.' }, { status: 400 });
	}
	if (!deleteWeight(locals.user!.id, date)) {
		return json({ error: 'Brak pomiaru w tym dniu.' }, { status: 404 });
	}
	return json({ ok: true });
}
