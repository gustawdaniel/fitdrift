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

	try {
		// 1. Podstawowe produkty (USDA FDC) — pierwszeństwo.
		const basic = (await searchBasicFoods(query)).map(basicFoodToResult);

		// 2. Produkty markowe i reszta (Open Food Facts).
		const off = (await searchProducts(query)).map((p) => toFood(p));

		return json({ results: [...basic, ...off] });
	} catch (err) {
		return json(
			{ error: err instanceof Error ? err.message : 'Błąd wyszukiwania' },
			{ status: 503 }
		);
	}
}
