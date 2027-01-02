/** Ewolucja diety w czasie: średnie kroczące makr i składników. Czyste funkcje, wspólne dla widoku płaskiego, 3D i testów. */
import type { NutrientKey } from './nutrients';

/** Udział energii: białko, węgle, tłuszcz (suma = 1). */
export type Mix = [number, number, number];
export interface MacroDay { date: string; protein: number; carbs: number; fat: number; entries: number }
export interface MixPoint { date: string; v: Mix }
export interface NutrientDay { date: string; kcal: number; sum: Partial<Record<NutrientKey, number>>; known: Partial<Record<NutrientKey, number>> }
export interface NutrientPoint { date: string; part: (number | null)[]; known: number[] }

export const WINDOW = 7;
/** Poniżej tej części kcal z podaną wartością wynik jest zbyt niepełny, by go pokazać. */
export const ENOUGH = 0.5;

export function mixOf(d: { protein: number; carbs: number; fat: number }): Mix | null {
	const e = [d.protein * 4, d.carbs * 4, d.fat * 9];
	const sum = e[0] + e[1] + e[2];
	return sum > 0 ? [e[0] / sum, e[1] / sum, e[2] / sum] : null;
}

export function mixDays(days: MacroDay[], today: string): MixPoint[] {
	return days.flatMap((d) => {
		const v = d.entries && d.date !== today ? mixOf(d) : null;
		return v ? [{ date: d.date, v }] : [];
	});
}

/** Średnia z ostatnich `size` zapisanych dni; zaczyna się od trzeciego dnia, bo wcześniej to szum. */
export function smoothMix(points: MixPoint[], size = WINDOW): MixPoint[] {
	return points.slice(2).map((p, i) => {
		const part = points.slice(Math.max(0, i + 3 - size), i + 3);
		return { date: p.date, v: [0, 1, 2].map((k) => part.reduce((s, q) => s + q.v[k], 0) / part.length) as Mix };
	});
}

/** Przerwa w zapisach: między tymi dniami nie wiemy, jak wyglądała dieta. */
export const GAP_DAYS = 10;
export const isGap = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 864e5 > GAP_DAYS;

/** Równomiernie wybrane indeksy, zawsze z pierwszym i ostatnim. */
export function sample(n: number, max: number): number[] {
	if (n <= max) return Array.from({ length: n }, (_, i) => i);
	return Array.from({ length: max }, (_, i) => Math.round((i * (n - 1)) / (max - 1)));
}

/** Składniki względem normy, średnio z 7 zapisanych dni; null = za mało danych (to nie zero). */
export function nutrientCourse(days: NutrientDay[], defs: { key: NutrientKey; ref: number }[], max = 90): NutrientPoint[] {
	const from = Math.min(2, days.length);
	return sample(days.length - from, max).map((s) => {
		const i = s + from;
		const part = days.slice(Math.max(0, i + 1 - WINDOW), i + 1);
		const kcal = part.reduce((a, d) => a + d.kcal, 0);
		const known = defs.map((n) => (kcal > 0 ? part.reduce((a, d) => a + (d.known[n.key] ?? 0), 0) / kcal : 0));
		return { date: days[i].date, known, part: defs.map((n, k) => (known[k] < ENOUGH ? null : part.reduce((a, d) => a + (d.sum[n.key] ?? 0), 0) / part.length / n.ref)) };
	});
}

/** 0 = daleko od normy, 1 = norma osiągnięta (albo limit zachowany). */
export const adequacy = (part: number, limit: boolean) => (limit ? Math.min(1, Math.max(0, 2 - part)) : Math.min(1, Math.max(0, part)));

/** Znaczniki osi czasu: tygodnie dla krótkich okresów, miesiące dla dłuższych. */
export function timeTicks(from: string, to: string): { date: string; label: string }[] {
	const span = (Date.parse(to) - Date.parse(from)) / 864e5;
	const out: { date: string; label: string }[] = [];
	for (let t = Date.parse(from); t <= Date.parse(to); t += 864e5) {
		const d = new Date(t);
		if (span > 45 ? d.getUTCDate() !== 1 : span > 10 ? d.getUTCDay() !== 1 : (t - Date.parse(from)) / 864e5 % 2) continue;
		out.push({ date: d.toISOString().slice(0, 10), label: d.toLocaleDateString('pl-PL', span > 45 ? { month: 'short', timeZone: 'UTC' } : { day: 'numeric', month: 'short', timeZone: 'UTC' }) });
	}
	return out;
}
