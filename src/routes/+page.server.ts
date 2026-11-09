import { db, getSettings, isDate, localDate, weightSeries } from '../lib/server/db';
import type { FoodLog } from '../lib/types';
import { NUTRIENT_KEYS } from '../lib/nutrients';

export function load({ url, locals }) {
	const uid = locals.user!.id;
	const today = localDate();
	const param = url.searchParams.get('d');
	const day = isDate(param) && param <= today ? param : today;

	const entries = db()
		.prepare(
			`SELECT id, date, name, meal, quantity, units, calories, protein, fat, carbs,
              meta, eaten_time, ${NUTRIENT_KEYS.join(', ')}
       FROM food_logs WHERE user_id = ? AND deleted = 0 AND date = ?
       ORDER BY COALESCE(eaten_time, '99'), id ASC`
		)
		.all(uid, day) as unknown as FoodLog[];

	const weights = weightSeries(uid);
	return {
		today,
		day,
		entries,
		settings: getSettings(uid),
		dayWeight: weights.find((w) => w.date === day)?.weight ?? null,
		lastWeight: weights.at(-1) ?? null
	};
}
