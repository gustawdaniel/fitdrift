import { once, requestKey } from '../../../../../lib/server/idempotency';
import { answer, mealId } from '../../../../../lib/server/mealHttp';
import { undoMeal } from '../../../../../lib/server/meals';

export function POST({ params, request, locals }) {
	const uid = locals.user!.id;
	return answer(uid, Number(params.id), () => once(uid, requestKey(request), () => undoMeal(uid, mealId(params))));
}
