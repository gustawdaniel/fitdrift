import { chartDetails } from '../../lib/chartData';
import { chartRows, nutrientDays } from '../../lib/server/chartRows';
import { weekdayPatterns } from '../../lib/server/patterns';
import { dailySeries, fitnessRange, hourlyMacros, getSettings, localDate, weightSeries } from '../../lib/server/db';

const RANGES = [7, 30, 90] as const;

export function load({ url, locals }) {
	const uid = locals.user!.id;
	const today = localDate();
	const n = Number(url.searchParams.get('n'));
	const days = (RANGES as readonly number[]).includes(n) ? n : 30;
	const settings = getSettings(uid);
	const series = dailySeries(uid, today, days);
	const from = series[0]?.date ?? today;
	const more = { ...chartDetails(chartRows(uid, today, days), today), year: dailySeries(uid, today, 371).map(({ date, kcal, entries }) => ({ date, kcal, entries })) };
	const year = dailySeries(uid, today, 365).filter((d) => d.entries).map(({ date, protein, carbs, fat, entries }) => ({ date, protein, carbs, fat, entries }));
	const evolution = { macros: year, nutrients: nutrientDays(uid, today, 365) };
	// cele zawsze z ustawień — budżety z Lose It były liczone z błędnego profilu
	return { today, days, ranges: RANGES, series, byHour: hourlyMacros(uid, today, days), patterns: weekdayPatterns(uid), weights: weightSeries(uid), fitness: fitnessRange(uid, from, today), settings, more, evolution };
}
