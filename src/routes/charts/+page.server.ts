import { weekdayPatterns } from '../../lib/server/patterns';
import { dailySeries, hourlyMacros, getSettings, localDate, weightSeries } from '../../lib/server/db';

const RANGES = [7, 30, 90] as const;

export function load({ url, locals }) {
	const uid = locals.user!.id;
	const today = localDate();
	const n = Number(url.searchParams.get('n'));
	const days = (RANGES as readonly number[]).includes(n) ? n : 30;
	// cele zawsze z ustawień — budżety z Lose It były liczone z błędnego profilu
	return { today, days, ranges: RANGES, series: dailySeries(uid, today, days), byHour: hourlyMacros(uid, today, days), patterns: weekdayPatterns(uid), weights: weightSeries(uid), settings: getSettings(uid) };
}
