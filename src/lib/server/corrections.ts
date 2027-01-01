import type { Meal, MealOp, Product } from '../meal';
import { foodKey, readPer100 } from '../meal';
import { postGemini, type FoodImage } from './gemini';
import type { Preference } from './preferences';

/**
 * Poprawka słowami („majonez był light, sera było 40 g”) → lista operacji na składnikach.
 * Model wybiera tylko, CO zmienić. Nie dostaje możliwości przepisania posiłku, a przeliczenie robi applyOps.
 */
export class NoCorrectionError extends Error {}

const SCHEMA = {
	type: 'OBJECT',
	properties: {
		changes: {
			type: 'ARRAY',
			items: {
				type: 'OBJECT',
				properties: {
					action: { type: 'STRING', enum: ['quantity', 'replace', 'remove', 'add', 'scale_meal'] },
					item: { type: 'STRING', description: 'id składnika z listy (quantity, replace, remove)' },
					grams: { type: 'NUMBER', description: 'nowa ilość w gramach' },
					factor: { type: 'NUMBER', description: 'scale_meal: mnożnik całego posiłku, np. 0.5' },
					name: { type: 'STRING', description: 'replace, add: nazwa produktu' },
					remembered: { type: 'INTEGER', description: 'id zapamiętanego produktu, jeśli użytkownik mówi o swoim stałym produkcie' },
					kcal_100g: { type: 'NUMBER' },
					protein_100g: { type: 'NUMBER' },
					fat_100g: { type: 'NUMBER' },
					carbs_100g: { type: 'NUMBER' }
				},
				required: ['action']
			}
		}
	},
	required: ['changes']
};

export async function proposeCorrection(meal: Meal, prefs: Preference[], text: string, audio?: FoodImage): Promise<MealOp[]> {
	const list = meal.items.map((it) => `${it.id}: ${it.name}${it.was ? ` (rozpoznane jako: ${it.was})` : ''}, ${it.grams ? `${it.grams} g` : 'ilość nieznana'}, ${Math.round(it.calories)} kcal`).join('\n');
	const known = prefs.slice(0, 60).map((p) => `${p.id}: „${p.phrase}” = ${p.product.name}${p.product.brand ? ` (${p.product.brand})` : ''}`).join('\n');
	const prompt = `Użytkownik poprawia zapisany posiłek „${meal.name}”. Zwróć WYŁĄCZNIE zmiany, o których mówi. Składników, o których nie wspomina, nie wymieniaj.

Składniki (id: nazwa, ilość):
${list}

Zapamiętane produkty użytkownika (id: nazwa = produkt):
${known || '(brak)'}

Zasady:
- „było 40 g” → quantity z grams. „połowa ryżu” → quantity z przeliczonymi gramami.
- „był light”, „to był indyk, nie kurczak” → replace: name i wartości na 100 g (kcal_100g, protein_100g, fat_100g, carbs_100g) typowe dla tego produktu; grams tylko, gdy użytkownik podał ilość.
- „mój stały / mój zwykły / usual” → replace z remembered, jeśli pasuje produkt z listy. Gdy nie pasuje żaden, podaj name i wartości na 100 g.
- Kilka zmian jednego składnika połącz w jedną pozycję replace z grams.
- „zapomniałem dodać…” → add z grams, name i wartościami na 100 g. „nie było…” → remove.
- „zjadłem połowę całości” → scale_meal z factor.
- Nazwy w języku, w którym są składniki. Gdy nic nie pasuje do posiłku, zwróć pustą listę.
${audio ? 'Poprawka jest na nagraniu.' : `Poprawka: ${text}`}`;
	const parts: Record<string, unknown>[] = [{ text: prompt }];
	if (audio) parts.unshift({ inline_data: { mime_type: audio.mimeType, data: audio.data } });
	const data = await postGemini({ contents: [{ parts }], generationConfig: { responseMimeType: 'application/json', responseSchema: SCHEMA, temperature: 0 } }, { source: 'gemini', mode: audio ? 'correct_voice' : 'correct', items: meal.items.length });
	let raw: unknown;
	try {
		raw = JSON.parse(data.candidates?.[0]?.content?.parts?.[0]?.text ?? '');
	} catch {
		throw new Error('Gemini: poprawka nie jest JSON');
	}
	// bez liczby w poprawce („trochę mniej sosu”) gramy dobrał model; w nagraniu tego nie widać, więc zakładamy to samo
	return readCorrection(raw, meal, prefs, !/\d/.test(text));
}

/** Odpowiedź modelu → operacje. Nieznane składniki i niepełne zmiany odpadają, zamiast zgadywać. */
export function readCorrection(raw: unknown, meal: Meal, prefs: Preference[], rough = false): MealOp[] {
	const about = rough ? { rough } : {};
	const list = (raw as { changes?: unknown })?.changes;
	const ops: MealOp[] = [];
	const used = new Set<string>();
	const num = (v: unknown, max = 10_000) => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= max ? v : null);
	for (const c of (Array.isArray(list) ? list : []).slice(0, 30) as Record<string, unknown>[]) {
		if (!c || typeof c !== 'object') continue;
		const grams = num(c.grams);
		if (c.action === 'scale_meal') {
			const factor = num(c.factor, 20);
			if (factor && factor !== 1) ops.push({ op: 'scale', factor });
			continue;
		}
		const product = (): Product | null => {
			const pref = prefs.find((p) => p.id === c.remembered);
			if (pref) return pref.product;
			const per100 = readPer100({ kcal: c.kcal_100g, protein: c.protein_100g, fat: c.fat_100g, carbs: c.carbs_100g });
			const name = typeof c.name === 'string' ? c.name.trim().slice(0, 150) : '';
			return name && per100.kcal != null ? { name, source: 'ai', per100 } : null;
		};
		if (c.action === 'add') {
			const p = product();
			if (p && grams) ops.push({ op: 'add', product: p, grams, ...about });
			continue;
		}
		const item = meal.items.find((it) => it.id === c.item);
		if (!item || used.has(item.id)) continue;
		if (c.action === 'remove') ops.push({ op: 'remove', item: item.id });
		else if (c.action === 'quantity' && grams) ops.push({ op: 'set_quantity', item: item.id, grams, ...about });
		else if (c.action === 'replace') {
			const p = product();
			if (!p || (!grams && !(item.grams > 0))) continue;
			// model czasem „podmienia” na to samo, gdy chodziło tylko o ilość
			if (p.source === 'ai' && foodKey(p.name) === foodKey(item.name)) {
				if (!grams) continue;
				ops.push({ op: 'set_quantity', item: item.id, grams, ...about });
			} else ops.push({ op: 'replace', item: item.id, product: p, ...(grams ? { grams, ...about } : {}) });
		} else continue;
		used.add(item.id);
	}
	if (!ops.length) throw new NoCorrectionError('Nie wiem, co poprawić. Napisz, który składnik się nie zgadza.');
	return ops;
}
