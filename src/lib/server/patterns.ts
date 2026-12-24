/**
 * Wzorce „dzień tygodnia × pora dnia” liczone z `food_logs` (M5.4).
 *
 * Mianownik jak w insights.ts: **tylko dni naprawdę zapisane**. Dzień bez wpisów (albo z wpisami
 * bez kalorii) to brak danych, nie 0 kcal. Dzisiejszy dzień jeszcze trwa, więc okno kończy się wczoraj.
 *
 * Strefa: `date` i `eaten_time` są zapisywane w czasie Europe/Warsaw (db.ts), więc dzień tygodnia
 * i pora wynikają wprost z tych pól, bez przeliczania przez UTC. Strefa ma znaczenie tylko przy
 * ustaleniu, który dzień jest „dziś” (localDate).
 *
 * Dwa zbiory dni:
 * - średnie dni tygodnia: całe okno, także wpisy bez godziny,
 * - oś pory dnia: dopiero od TIMES_SINCE i tylko dni, w których godzinę ma co najmniej
 *   MIN_TIMED_KCAL_PCT kalorii. Inaczej kalorie bez godziny udawałyby, że o danej porze nic nie zjedzono.
 *
 * Wniosek pojawia się dopiero, gdy spełnione są wszystkie warunki:
 * - MIN_LOGGED_DAYS dni łącznie (3 tygodnie) i MIN_DAYS_PER_WEEKDAY dni tego dnia tygodnia,
 * - różnica co najmniej MIN_DIFF_KCAL (cały dzień) lub MIN_PART_DIFF_KCAL (pora dnia),
 * - MIN_CONSISTENT_PCT tych dni leży po tej samej stronie średniej (jedno wesele to nie wzorzec),
 * - różnica względem pozostałych dni wystaje ponad zwykły rozrzut: statystyka t ≥ MIN_T.
 *   Dla pór próg jest wyższy, bo porównań jest 35, a nie 7, więc łatwiej o przypadkowe trafienie.
 */
import { DAY_PARTS, type DayPart, type PatternConclusion, type WeekdayPatterns } from '../patterns';
import { addDays, db, localDate } from './db';

/** Od tego dnia aplikacja zapisuje godzinę posiłku. */
export const TIMES_SINCE = '2026-10-29';
/** Krótsze okno prawie nigdy nie zbierze MIN_DAYS_PER_WEEKDAY dni każdego dnia tygodnia. */
export const PATTERN_DAYS = 90;
export const MIN_LOGGED_DAYS = 21;
export const MIN_DAYS_PER_WEEKDAY = 4;
export const MIN_DIFF_KCAL = 150;
export const MIN_PART_DIFF_KCAL = 100;
export const MIN_CONSISTENT_PCT = 75;
export const MIN_TIMED_KCAL_PCT = 90;
export const MIN_T = { weekday: 2.7, part: 3.5 };
const MAX_PART_CONCLUSIONS = 3;

const IN_WEEKDAY = ['W poniedziałki', 'We wtorki', 'W środy', 'W czwartki', 'W piątki', 'W soboty', 'W niedziele'];
const IN_PART: Record<DayPart, string> = {
	night: 'w nocy',
	morning: 'rano',
	midday: 'w południe',
	afternoon: 'po południu',
	evening: 'wieczorem'
};

interface Day {
	date: string;
	weekday: number;
	kcal: number;
	timed_kcal: number;
	parts: Record<DayPart, number>;
}

/** 0 = poniedziałek … 6 = niedziela; liczone z samej daty, bez strefy serwera. */
export function weekdayOf(date: string): number {
	return (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
}

const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;
const squares = (v: number[]) => {
	const m = mean(v);
	return v.reduce((s, x) => s + (x - m) ** 2, 0);
};
const round10 = (v: number) => Math.round(v / 10) * 10;

/** Różnica średniej `own` względem średniej wszystkich dni albo null, gdy nie spełnia progów. */
function clearDifference(own: number[], rest: number[], minDiff: number, minT: number) {
	const n = own.length + rest.length;
	if (n < MIN_LOGGED_DAYS || own.length < MIN_DAYS_PER_WEEKDAY || !rest.length) return null;
	const average = mean(own);
	const baseline = mean([...own, ...rest]);
	const diff = average - baseline;
	if (Math.abs(diff) < minDiff) return null;
	const sameSide = own.filter((v) => (v - baseline) * diff > 0).length;
	if ((sameSide / own.length) * 100 < MIN_CONSISTENT_PCT) return null;
	const variance = (squares(own) + squares(rest)) / (n - 2);
	const error = Math.sqrt(variance * (1 / own.length + 1 / rest.length));
	if (Math.abs(average - mean(rest)) < minT * error) return null;
	return { average, baseline, diff };
}

function sentence(weekday: number, part: DayPart | null, diff: number): string {
	const when = part ? `${IN_WEEKDAY[weekday]} ${IN_PART[part]}` : IN_WEEKDAY[weekday];
	const kcal = round10(Math.abs(diff)).toLocaleString('pl-PL');
	const amount = diff > 0 ? `+${kcal} kcal więcej` : `${kcal} kcal mniej`;
	return `${when} jesz ${amount} niż średnio${part ? ' o tej porze' : ''}`;
}

/** Średnia energia wg dnia tygodnia i pory dnia w `days` zamkniętych dniach; `now` tylko do testów. */
export function weekdayPatterns(userId: number, days = PATTERN_DAYS, now = new Date()): WeekdayPatterns {
	const span = Math.max(1, Math.trunc(days));
	const to = addDays(localDate(now), -1);
	const from = addDays(to, -(span - 1));
	const hour = 'CAST(substr(eaten_time, 1, 2) AS INTEGER)';
	const partSums = DAY_PARTS.map(
		(p) => `SUM(CASE WHEN ${hour} >= ${p.from} AND ${hour} < ${p.to} THEN calories ELSE 0 END) AS ${p.key}`
	).join(', ');
	const rows = db()
		.prepare(
			`SELECT date, SUM(calories) AS kcal,
              SUM(CASE WHEN eaten_time IS NOT NULL THEN calories ELSE 0 END) AS timed_kcal, ${partSums}
       FROM food_logs WHERE user_id = ? AND deleted = 0 AND date BETWEEN ? AND ?
       GROUP BY date HAVING SUM(calories) > 0 ORDER BY date`
		)
		.all(userId, from, to) as unknown as ({ date: string; kcal: number; timed_kcal: number } & Record<DayPart, number>)[];
	const logged = rows.map<Day>((r) => ({
		date: r.date,
		weekday: weekdayOf(r.date),
		kcal: r.kcal,
		timed_kcal: r.timed_kcal,
		parts: r
	}));

	const sinceTimes = logged.filter((d) => d.date >= TIMES_SINCE);
	// mnożenie zamiast dzielenia: 900/1000 kcal to dokładnie 90%, bez błędu zaokrąglenia float
	const timed = sinceTimes.filter((d) => d.timed_kcal * 100 >= d.kcal * MIN_TIMED_KCAL_PCT);

	const weekdays: WeekdayPatterns['weekdays'] = [];
	const cells: WeekdayPatterns['time_of_day']['cells'] = [];
	const wholeDay: PatternConclusion[] = [];
	const byPart: PatternConclusion[] = [];

	const conclude = (
		list: PatternConclusion[],
		pool: Day[],
		weekday: number,
		part: DayPart | null,
		value: (d: Day) => number
	) => {
		const own = pool.filter((d) => d.weekday === weekday).map(value);
		const rest = pool.filter((d) => d.weekday !== weekday).map(value);
		const found = part
			? clearDifference(own, rest, MIN_PART_DIFF_KCAL, MIN_T.part)
			: clearDifference(own, rest, MIN_DIFF_KCAL, MIN_T.weekday);
		if (found) {
			list.push({
				kind: part ? 'weekday_part' : 'weekday',
				weekday,
				part,
				diff_kcal: Math.round(found.diff),
				average_kcal: Math.round(found.average),
				baseline_kcal: Math.round(found.baseline),
				days: own.length,
				text: sentence(weekday, part, found.diff)
			});
		}
		return {
			days: own.length,
			average_kcal: own.length ? Math.round(mean(own)) : null,
			enough_data: own.length >= MIN_DAYS_PER_WEEKDAY
		};
	};

	for (let weekday = 0; weekday < 7; weekday++) {
		weekdays.push({ weekday, ...conclude(wholeDay, logged, weekday, null, (d) => d.kcal) });
		for (const { key } of DAY_PARTS) {
			cells.push({ weekday, part: key, ...conclude(byPart, timed, weekday, key, (d) => d.parts[key]) });
		}
	}
	const strongest = (a: PatternConclusion, b: PatternConclusion) => Math.abs(b.diff_kcal) - Math.abs(a.diff_kcal);
	wholeDay.sort(strongest);
	byPart.sort(strongest);

	return {
		window: { from, to, days: span },
		timezone: 'Europe/Warsaw',
		thresholds: {
			min_logged_days: MIN_LOGGED_DAYS,
			min_days_per_weekday: MIN_DAYS_PER_WEEKDAY,
			min_diff_kcal: MIN_DIFF_KCAL,
			min_part_diff_kcal: MIN_PART_DIFF_KCAL,
			min_consistent_pct: MIN_CONSISTENT_PCT,
			max_part_conclusions: MAX_PART_CONCLUSIONS
		},
		weekdays,
		logged_days: logged.length,
		average_kcal: logged.length ? Math.round(mean(logged.map((d) => d.kcal))) : null,
		time_of_day: {
			times_since: TIMES_SINCE,
			from: from > TIMES_SINCE ? from : TIMES_SINCE,
			days: timed.length,
			skipped_days: sinceTimes.length - timed.length,
			enough_data: timed.length >= MIN_LOGGED_DAYS && cells.some((c) => c.enough_data),
			cells
		},
		enough_data: logged.length >= MIN_LOGGED_DAYS && weekdays.some((w) => w.enough_data),
		conclusions: [...wholeDay, ...byPart.slice(0, MAX_PART_CONCLUSIONS)]
	};
}
