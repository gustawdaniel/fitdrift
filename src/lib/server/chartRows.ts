import type { ChartRow } from '../chartData';
import type { NutrientDay } from '../evolution';
import { NUTRIENT_KEYS } from '../nutrients';
import { addDays, db } from './db';

/** Wpisy z `days` dni kończących się na `to`, tylko z polami potrzebnymi wykresom. */
export function chartRows(userId: number, to: string, days: number): ChartRow[] {
	return db()
		.prepare(
			`SELECT date, name, quantity, units, calories, protein, fat, carbs, eaten_time, meta, ${NUTRIENT_KEYS.join(', ')}
       FROM food_logs WHERE user_id = ? AND deleted = 0 AND date BETWEEN ? AND ? ORDER BY date, eaten_time, id`
		)
		.all(userId, addDays(to, -(days - 1)), to) as unknown as ChartRow[];
}

/** Dzienne sumy składników i kcal z wpisów, które daną wartość mają (bez dziś — dzień jeszcze trwa). */
export function nutrientDays(userId: number, today: string, days: number): NutrientDay[] {
	const rows = db()
		.prepare(
			`SELECT date, SUM(calories) AS kcal, ${NUTRIENT_KEYS.map((k) => `SUM(${k}) AS s_${k}, SUM(CASE WHEN ${k} IS NOT NULL THEN calories END) AS k_${k}`).join(', ')}
       FROM food_logs WHERE user_id = ? AND deleted = 0 AND date >= ? AND date < ? GROUP BY date HAVING SUM(calories) > 0 ORDER BY date`
		)
		.all(userId, addDays(today, -(days - 1)), today) as unknown as Record<string, number | null>[];
	return rows.map((r) => {
		const out: NutrientDay = { date: String(r.date), kcal: Math.round(r.kcal ?? 0), sum: {}, known: {} };
		for (const k of NUTRIENT_KEYS) {
			const sum = r[`s_${k}`];
			if (sum == null) continue;
			out.sum[k] = Math.round(sum * 100) / 100;
			out.known[k] = Math.round(r[`k_${k}`] ?? 0);
		}
		return out;
	});
}
