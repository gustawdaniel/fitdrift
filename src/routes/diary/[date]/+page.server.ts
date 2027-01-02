import { redirect } from '@sveltejs/kit';
import { db, getSettings, isDate, localDate } from '../../../lib/server/db';
import { usualBefore } from '../../../lib/server/usual';
import { NUTRIENT_KEYS } from '../../../lib/nutrients';
import type { FoodLog } from '../../../lib/types';
import { shiftDate } from '../../../lib/week';

const COLS = `id, date, name, meal, quantity, units, calories, protein, fat, carbs, meta, eaten_time, ${NUTRIENT_KEYS.join(', ')}`;

/** Jeden dzień z Dziennika z bliska. */
export function load({ params, locals }) {
	const uid = locals.user!.id;
	const settings = getSettings(uid);
	const today = localDate();
	const { date } = params;
	if (settings.theme !== 'rhoe') redirect(303, '/');
	if (!isDate(date) || Number.isNaN(Date.parse(date)) || shiftDate(date, 0) !== date || date > today) redirect(303, '/diary');
	const entries = db().prepare(`SELECT ${COLS} FROM food_logs WHERE user_id = ? AND deleted = 0 AND date = ? ORDER BY COALESCE(eaten_time, '99'), id`).all(uid, date) as unknown as FoodLog[];
	return { today, date, entries, settings, usual: usualBefore(uid, date) };
}
