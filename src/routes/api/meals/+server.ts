import { json } from '@sveltejs/kit';
import { MealPatchError, readItem, type MealItem } from '../../../lib/meal';
import { isDate, localDate, type FoodLogMeta } from '../../../lib/server/db';
import { once, requestKey } from '../../../lib/server/idempotency';
import { answer, body } from '../../../lib/server/mealHttp';
import { createMeal, usualMeals } from '../../../lib/server/meals';

/** Ostatnie i najczęstsze posiłki do powtórzenia. */
export function GET({ url, locals }) {
	return json(usualMeals(locals.user!.id, (url.searchParams.get('q') ?? '').slice(0, 100)));
}

/** Zapisuje posiłek złożony z gotowych składników. Ponowienie z tym samym Idempotency-Key oddaje ten sam wpis. */
export function POST({ request, locals }) {
	const uid = locals.user!.id;
	return answer(uid, null, async () => {
		const b = await body(request);
		const items = (Array.isArray(b.items) ? b.items : [])
			.slice(0, 50)
			.map(readItem)
			.filter((it): it is MealItem => !!it && it.grams > 0)
			.map((it, i) => ({ ...it, id: `i${i + 1}` }));
		if (!items.length) throw new MealPatchError('Posiłek bez składników.');
		const date = isDate(b.date) && b.date <= localDate() ? b.date : localDate();
		const time = typeof b.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(b.time) ? b.time : undefined;
		const source = (['barcode', 'search', 'manual', 'text', 'photo'].includes(b.source as string) ? b.source : 'search') as FoodLogMeta['source'];
		const name = typeof b.name === 'string' ? b.name.trim().slice(0, 300) : '';
		return once(uid, requestKey(request), () => ({ entry: createMeal(uid, { name, items, date, eaten_time: time, source }) }));
	}, 201);
}
