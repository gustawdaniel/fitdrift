import { usualCourse, type UsualCourse } from '../dayCourse';
import { addDays, db } from './db';

/** Z ilu wcześniejszych dni liczymy „zwykły dzień”. */
const BACK = 28;

/** Zwykły przebieg dnia z tygodni poprzedzających `date` (bez niego samego). */
export function usualBefore(userId: number, date: string): UsualCourse | null {
	const before = db()
		.prepare('SELECT date, eaten_time, calories FROM food_logs WHERE user_id = ? AND deleted = 0 AND date >= ? AND date < ?')
		.all(userId, addDays(date, -BACK), date) as { date: string; eaten_time: string | null; calories: number | null }[];
	return usualCourse(before);
}
