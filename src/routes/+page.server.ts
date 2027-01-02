import { redirect } from '@sveltejs/kit';
import { db, getSettings, isDate, localDate, weightSeries } from '../lib/server/db';
import { usualBefore } from '../lib/server/usual';
import type { FoodLog } from '../lib/types';
import { NUTRIENT_KEYS } from '../lib/nutrients';

export function load({ url, locals }) {
	const uid = locals.user!.id;
	const today = localDate();
	const param = url.searchParams.get('d');
	const day = isDate(param) && param <= today ? param : today;
	const settings = getSettings(uid);
	// motyw Rhoe ma tu tylko dziś, a inne dni w Dzienniku
	if (settings.theme === 'rhoe' && day !== today) redirect(303, `/diary/${day}`);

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
		settings,
		// Rhoe ma ten wykres w widoku dnia w Dzienniku
		usual: settings.theme === 'rhoe' || !entries.length ? null : usualBefore(uid, day),
		dayWeight: weights.find((w) => w.date === day)?.weight ?? null,
		lastWeight: weights.at(-1) ?? null
	};
}
