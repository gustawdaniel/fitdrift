import { json } from '@sveltejs/kit';
import { searchProducts, toFood } from '../../../../lib/server/off';
import { searchBasicFoods, basicFoodToResult } from '../../../../lib/server/fdc';

export async function POST({ request }) {
	let body: Record<string, unknown>;
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Nieprawidłowy JSON.' }, { status: 400 });
	}

	const query = typeof body.query === 'string' ? body.query.trim() : '';
	if (query.length < 2) {
		return json({ error: 'Wpisz min. 2 znaki.' }, { status: 400 });
	}
	if (query.length > 200) {
		return json({ error: 'Zapytanie może mieć maksymalnie 200 znaków.' }, { status: 400 });
	}

	// Oba źródła niezależnie: awaria jednego nie gasi wyników drugiego.
	const [basicRes, offRes] = await Promise.allSettled([
		// 1. Podstawowe produkty (USDA FDC) — pierwszeństwo.
		Promise.resolve().then(() => searchBasicFoods(query).map(basicFoodToResult)),
		// 2. Produkty markowe i reszta (Open Food Facts).
		searchProducts(query).then((ps) => ps.map((p) => toFood(p)))
	]);

	if (basicRes.status === 'rejected' && offRes.status === 'rejected') {
		const err = offRes.reason;
		return json(
			{ error: err instanceof Error ? err.message : 'Błąd wyszukiwania' },
			{ status: 503 }
		);
	}
	const basic = basicRes.status === 'fulfilled' ? basicRes.value : [];
	const off = offRes.status === 'fulfilled' ? offRes.value : [];
	return json({ results: [...basic, ...off] });
}
