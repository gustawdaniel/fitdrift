import type { ChartRow } from '../chartData';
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
