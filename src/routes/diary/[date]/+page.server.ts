import { redirect } from '@sveltejs/kit';
import { db, getSettings, isDate, localDate, weightSeries } from '../../../lib/server/db';
import { usualCourse } from '../../../lib/dayCourse';
import { NUTRIENT_KEYS } from '../../../lib/nutrients';
import type { FoodLog } from '../../../lib/types';
import { shiftDate } from '../../../lib/week';

const COLS = `id, date, name, meal, quantity, units, calories, protein, fat, carbs, meta, eaten_time, ${NUTRIENT_KEYS.join(', ')}`;
/** Z ilu wcześniejszych dni liczymy „zwykły dzień”. */
const BACK = 28;

/** Jeden dzień z Dziennika z bliska. */
export function load({ params, locals }) {
	const uid = locals.user!.id;
	const settings = getSettings(uid);
	const today = localDate();
	const { date } = params;
	if (settings.theme !== 'rhoe') redirect(303, '/');
	if (!isDate(date) || Number.isNaN(Date.parse(date)) || shiftDate(date, 0) !== date || date > today) redirect(303, '/diary');
	const entries = db().prepare(`SELECT ${COLS} FROM food_logs WHERE user_id = ? AND deleted = 0 AND date = ? ORDER BY COALESCE(eaten_time, '99'), id`).all(uid, date) as unknown as FoodLog[];
	const before = db()
		.prepare('SELECT date, eaten_time, calories FROM food_logs WHERE user_id = ? AND deleted = 0 AND date >= ? AND date < ?')
		.all(uid, shiftDate(date, -BACK), date) as { date: string; eaten_time: string | null; calories: number | null }[];
	return { today, date, entries, weight: weightSeries(uid).find((w) => w.date === date)?.weight ?? null, settings, usual: usualCourse(before) };
}
