/** Podsumowanie tygodnia w Dzienniku: średnie i dni w celu. Tydzień zaczyna się w poniedziałek. */
export const METRICS = ['kcal', 'protein', 'carbs', 'fat'] as const;
export type Metric = (typeof METRICS)[number];
export type DaySum = { date: string; entries: number } & Record<Metric, number>;
/** Białko to minimum, reszta to limity; null = bez celu. */
export type Targets = Record<Metric, number | null>;

const DAY = 86_400_000;
export const shiftDate = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
export const mondayOf = (date: string) => shiftDate(date, -((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7));

export const met = (d: Record<Metric, number>, m: Metric, t: Targets) => t[m] == null || (m === 'protein' ? d[m] >= t[m] : d[m] <= t[m]);

/**
 * Liczą się tylko zakończone dni z wpisami: pusty dzień to brak danych, nie zero, a dzisiejszy jeszcze trwa.
 * Gdy w tygodniu jest na razie tylko dziś, średnią jest dzisiejszy dzień, a cele czekają (of = 0).
 */
export function weekSummary(days: DaySum[], targets: Targets, today: string) {
	const logged = days.filter((d) => d.entries > 0);
	if (!logged.length) return null;
	const closed = logged.filter((d) => d.date !== today);
	const used = closed.length ? closed : logged;
	return {
		onlyToday: !closed.length,
		of: closed.length,
		metrics: METRICS.map((key) => ({
			key,
			avg: used.reduce((s, d) => s + d[key], 0) / used.length,
			ok: targets[key] == null ? null : closed.filter((d) => met(d, key, targets)).length
		})),
		all: closed.filter((d) => METRICS.every((m) => met(d, m, targets))).length
	};
}
