import { json } from '@sveltejs/kit';
import { deletePreference, listPreferences, readProduct, renamePreference, savePreference } from '../../../../lib/server/preferences';

export function GET({ locals }) {
	return json({ preferences: listPreferences(locals.user!.id) });
}

/** { phrase, product } — zapamiętaj wprost, np. „mój ser”. */
export async function POST({ request, locals }) {
	const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
	const product = readProduct(b.product);
	if (typeof b.phrase !== 'string' || !b.phrase.trim() || !product || product.per100.kcal == null) return json({ error: 'Podaj nazwę i produkt.' }, { status: 400 });
	savePreference(locals.user!.id, b.phrase, product);
	return json({ preferences: listPreferences(locals.user!.id) }, { status: 201 });
}

export async function PATCH({ request, locals }) {
	const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
	if (typeof b.phrase !== 'string' || !renamePreference(locals.user!.id, Number(b.id), b.phrase)) return json({ error: 'Nie można zmienić nazwy. Może taka już jest.' }, { status: 409 });
	return json({ preferences: listPreferences(locals.user!.id) });
}

export function DELETE({ url, locals }) {
	if (!deletePreference(locals.user!.id, Number(url.searchParams.get('id')))) return json({ error: 'Nie znaleziono.' }, { status: 404 });
	return json({ ok: true });
}
