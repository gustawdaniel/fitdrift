import { json } from '@sveltejs/kit';
import { cancelPendingMeal, pendingMeals, retryPendingMeal } from '../../../../lib/server/db';

/** Stan kolejki „w tle” — front odpytuje to, żeby pokazać „przetwarzam” i odświeżyć listę po zapisie. */
export async function GET({ locals }) {
	return json({ pending: pendingMeals(locals.user!.id) });
}

export async function DELETE({ url, locals }) {
	const id = Number(url.searchParams.get('id'));
	if (!Number.isInteger(id) || id <= 0) return json({ error: 'Nieprawidłowe id.' }, { status: 400 });
	if (!cancelPendingMeal(locals.user!.id, id)) {
		return json({ error: 'Nie można anulować (już się przetwarza albo zapisano).' }, { status: 409 });
	}
	return json({ ok: true });
}

/** Ponów pozycję z błędem; `text` uzupełnia opis, gdy samo zdjęcie nie wystarczyło. */
export async function POST({ request, locals }) {
	const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
	const id = Number(body.id);
	const text = typeof body.text === 'string' && body.text.trim() ? body.text.trim().slice(0, 1000) : undefined;
	if (!Number.isInteger(id) || id <= 0) return json({ error: 'Nieprawidłowe id.' }, { status: 400 });
	if (!retryPendingMeal(locals.user!.id, id, text)) return json({ error: 'Tej pozycji nie można ponowić.' }, { status: 409 });
	return json({ ok: true });
}
