import { isDate, localDate, localTime } from '../../../../../lib/server/db';
import { once, requestKey } from '../../../../../lib/server/idempotency';
import { answer, body, mealId } from '../../../../../lib/server/mealHttp';
import { copyMeal } from '../../../../../lib/server/meals';

/** { date?, time? } — bez nich kopia na teraz. */
export function POST({ params, request, locals }) {
	const uid = locals.user!.id;
	return answer(uid, null, async () => {
		const b = await body(request);
		const date = isDate(b.date) && b.date <= localDate() ? b.date : localDate();
		const time = typeof b.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(b.time) ? b.time : date === localDate() ? localTime() : null;
		return once(uid, requestKey(request), () => ({ entry: copyMeal(uid, mealId(params), date, time) }));
	}, 201);
}
