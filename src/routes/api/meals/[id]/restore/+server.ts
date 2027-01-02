import { answer, mealId } from '../../../../../lib/server/mealHttp';
import { restoreMeal } from '../../../../../lib/server/meals';

export function POST({ params, locals }) {
	const uid = locals.user!.id;
	return answer(uid, null, () => ({ entry: restoreMeal(uid, mealId(params)) }));
}
