import { json } from '@sveltejs/kit';
import { deleteWeight, isDate, localDate, recordWeighIn, warsawInstant } from '../../../lib/server/db';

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
	let measuredAt: string | null = null;
	if (body.time != null) {
		measuredAt = typeof body.time === 'string' ? warsawInstant(date, body.time) : null;
		if (!measuredAt) return json({ error: 'Nieprawidłowa godzina (GG:MM).' }, { status: 400 });
	}
	const { measured_at } = recordWeighIn(locals.user!.id, { date, weight, measuredAt, source: 'web' });
	return json({ date, weight, measured_at }, { status: 201 });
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
