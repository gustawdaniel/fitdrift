import { json } from '@sveltejs/kit';
import { fetchProductByBarcode, toFood } from '../../../../lib/server/off';

export async function POST({ request }) {
	let body: Record<string, unknown>;
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Nieprawidłowy JSON.' }, { status: 400 });
	}

	const barcode = typeof body.barcode === 'string' ? body.barcode.trim() : '';
	if (!/^\d{4,14}$/.test(barcode)) {
		return json({ error: 'Podaj poprawny kod kreskowy (4–14 cyfr).' }, { status: 400 });
	}
	const gramsRaw = body.grams;
	const grams =
		typeof gramsRaw === 'number' && Number.isFinite(gramsRaw) && gramsRaw > 0 ? gramsRaw : null;

	try {
		const p = await fetchProductByBarcode(barcode);
		if (!p) {
			return json({ error: `Nie znaleziono produktu ${barcode} w Open Food Facts.` }, { status: 404 });
		}
		const { food, per100 } = toFood(p, grams ?? undefined);
		return json({ food, per100 });
	} catch (err) {
		return json(
			{ error: err instanceof Error ? err.message : 'Błąd Open Food Facts' },
			{ status: 503 }
		);
	}
}
