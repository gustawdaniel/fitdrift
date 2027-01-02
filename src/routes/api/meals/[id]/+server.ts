import { deleteFoodLog } from '../../../../lib/server/db';
import { once, requestKey } from '../../../../lib/server/idempotency';
import { answer, body, mealId, readOps } from '../../../../lib/server/mealHttp';
import { canUndo, getEntry, MealNotFound, patchMeal } from '../../../../lib/server/meals';

export function GET({ params, locals }) {
	const uid = locals.user!.id;
	return answer(uid, null, () => {
		const entry = getEntry(uid, mealId(params));
		return { entry, can_undo: canUndo(uid, entry) };
	});
}

/** { ops, tag } — operacje z lib/meal.ts; `tag` ze stanu, na który patrzył użytkownik. */
export function PATCH({ params, request, locals }) {
	const uid = locals.user!.id;
	return answer(uid, Number(params.id), async () => {
		const id = mealId(params);
		const b = await body(request);
		const ops = readOps(b.ops);
		return once(uid, requestKey(request), () => patchMeal(uid, id, ops, { tag: typeof b.tag === 'string' ? b.tag : null }));
	});
}

/** Usunięcie jest miękkie — /restore przywraca wpis. */
export function DELETE({ params, locals }) {
	const uid = locals.user!.id;
	return answer(uid, null, () => {
		if (!deleteFoodLog(uid, mealId(params))) throw new MealNotFound();
		return { ok: true };
	});
}
