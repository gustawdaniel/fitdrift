import { redirect } from '@sveltejs/kit';
import { db, getSettings, isDate, localDate, weightSeries } from '../../lib/server/db';
import { NUTRIENT_KEYS } from '../../lib/nutrients';
import type { FoodLog } from '../../lib/types';
import { mondayOf, shiftDate } from '../../lib/week';

const COLS = `id, date, name, meal, quantity, units, calories, protein, fat, carbs, meta, eaten_time, ${NUTRIENT_KEYS.join(', ')}`;

/** Dziennik tydzień po tygodniu (`w` = dowolny dzień tygodnia). W pozostałych motywach dzień po dniu pokazuje strona główna. */
export function load({ url, locals }) {
	const uid = locals.user!.id;
	const settings = getSettings(uid);
	if (settings.theme !== 'rhoe') redirect(303, '/');
	const today = localDate();
	const param = url.searchParams.get('w');
	const at = isDate(param) && !Number.isNaN(Date.parse(param)) && param <= today ? param : today;
	const monday = mondayOf(at);
	const sunday = shiftDate(monday, 6);
	const rows = db()
		.prepare(`SELECT ${COLS} FROM food_logs WHERE user_id = ? AND deleted = 0 AND date BETWEEN ? AND ? ORDER BY COALESCE(eaten_time, '99'), id`)
		.all(uid, monday, sunday) as unknown as FoodLog[];
	const weights = new Map(weightSeries(uid).map((w) => [w.date, w.weight]));
	const days = Array.from({ length: 7 }, (_, i) => shiftDate(sunday, -i))
		.filter((date) => date <= today)
		.map((date) => ({ date, weight: weights.get(date) ?? null, entries: rows.filter((r) => r.date === date) }));
	const logged = (db().prepare('SELECT DISTINCT date FROM food_logs WHERE user_id = ? AND deleted = 0 ORDER BY date').all(uid) as { date: string }[]).map((r) => r.date);
	const review = db()
		.prepare(`SELECT ${COLS} FROM food_logs WHERE user_id = ? AND deleted = 0 AND json_valid(meta) AND json_extract(meta, '$.review') = 1 ORDER BY date DESC, id DESC LIMIT 30`)
		.all(uid) as unknown as FoodLog[];
	return { today, monday, days, prev: logged.length && logged[0] < monday ? shiftDate(monday, -7) : null, next: sunday < today ? shiftDate(monday, 7) : null, settings, review, logged };
}
