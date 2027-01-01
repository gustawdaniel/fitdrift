import { redirect } from '@sveltejs/kit';
import { db, getSettings, isDate, localDate, weightSeries } from '../../lib/server/db';
import { NUTRIENT_KEYS } from '../../lib/nutrients';
import type { FoodLog } from '../../lib/types';

const DAYS = 14;
const COLS = `id, date, name, meal, quantity, units, calories, protein, fat, carbs, meta, eaten_time, ${NUTRIENT_KEYS.join(', ')}`;

/** Dziennik jako oś czasu: 14 dni naraz. W pozostałych motywach dzień po dniu pokazuje strona główna. */
export function load({ url, locals }) {
	const uid = locals.user!.id;
	if (getSettings(uid).theme !== 'rhoe') redirect(303, '/');
	const today = localDate();
	const param = url.searchParams.get('to');
	const to = isDate(param) && param <= today ? param : today;
	const back = (n: number) => new Date(Date.parse(`${to}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
	const from = back(DAYS - 1);
	const rows = db()
		.prepare(`SELECT ${COLS} FROM food_logs WHERE user_id = ? AND deleted = 0 AND date BETWEEN ? AND ? ORDER BY COALESCE(eaten_time, '99'), id`)
		.all(uid, from, to) as unknown as FoodLog[];
	const weights = new Map(weightSeries(uid).map((w) => [w.date, w.weight]));
	const days = Array.from({ length: DAYS }, (_, i) => back(i)).map((date) => ({ date, weight: weights.get(date) ?? null, entries: rows.filter((r) => r.date === date) }));
	const older = db().prepare('SELECT MAX(date) AS d FROM food_logs WHERE user_id = ? AND deleted = 0 AND date < ?').get(uid, from) as { d: string | null };
	const review = db()
		.prepare(`SELECT ${COLS} FROM food_logs WHERE user_id = ? AND deleted = 0 AND json_valid(meta) AND json_extract(meta, '$.review') = 1 ORDER BY date DESC, id DESC LIMIT 30`)
		.all(uid) as unknown as FoodLog[];
	return { today, days, older: older.d, newest: to === today, review };
}
