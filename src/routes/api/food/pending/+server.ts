import { json } from '@sveltejs/kit';
import { cancelPendingMeal, pendingMeals } from '../../../../lib/server/db';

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
