import { chartDetails } from '../../lib/chartData';
import { chartRows } from '../../lib/server/chartRows';
import { weekdayPatterns } from '../../lib/server/patterns';
import { dailySeries, hourlyMacros, getSettings, localDate, weightSeries } from '../../lib/server/db';

const RANGES = [7, 30, 90] as const;

export function load({ url, locals }) {
	const uid = locals.user!.id;
	const today = localDate();
	const n = Number(url.searchParams.get('n'));
	const days = (RANGES as readonly number[]).includes(n) ? n : 30;
	const settings = getSettings(uid);
	// dodatkowe wykresy są na razie tylko w motywie Rhoe
	const more = settings.theme === 'rhoe' ? { ...chartDetails(chartRows(uid, today, days), today), year: dailySeries(uid, today, 371).map(({ date, kcal, entries }) => ({ date, kcal, entries })) } : null;
	// cele zawsze z ustawień — budżety z Lose It były liczone z błędnego profilu
	return { today, days, ranges: RANGES, series: dailySeries(uid, today, days), byHour: hourlyMacros(uid, today, days), patterns: weekdayPatterns(uid), weights: weightSeries(uid), settings, more };
}
