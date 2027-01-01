/** Przebieg dnia: jak energia narastała posiłek po posiłku i jak zwykle narasta u tej osoby. */
import { energyOf, type Energy } from './chartData';
import type { FoodLog } from './types';
import { mealError } from './uncertainty';

export const minutes = (time: string | null | undefined) => {
	const m = /^(\d{2}):(\d{2})/.exec(time ?? '');
	return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/** Stan po posiłku; `error` to typowy błąd całej dotychczasowej sumy. */
export interface Step extends Energy {
	at: number;
	kcal: number;
	error: number;
	meals: { name: string; kcal: number }[];
}
export function dayCourse(entries: FoodLog[]) {
	const timed = entries
		.flatMap((e) => {
			const at = minutes(e.eaten_time);
			return at != null && (e.calories ?? 0) > 0 ? [{ at, e }] : [];
		})
		.sort((a, b) => a.at - b.at);
	const steps: Step[] = [];
	for (const { at, e } of timed) {
		const last = steps.at(-1);
		const kcal = e.calories!;
		const part = energyOf(kcal, e.protein ?? 0, e.carbs ?? 0, e.fat ?? 0);
		const sum = (k: keyof Energy) => (last?.[k] ?? 0) + part[k];
		const meal = { name: e.name, kcal };
		const next: Step = { at, kcal: (last?.kcal ?? 0) + kcal, protein: sum('protein'), carbs: sum('carbs'), fat: sum('fat'), rest: sum('rest'), error: Math.hypot(last?.error ?? 0, mealError(e)), meals: [meal] };
		if (last?.at === at) steps[steps.length - 1] = { ...next, meals: [...last.meals, meal] };
		else steps.push(next);
	}
	return { steps, untimed: entries.length - timed.length };
}

/** Godzina, o której była już co najmniej połowa energii. */
export const halfAt = (steps: { at: number; kcal: number }[]) => steps.find((s) => s.kcal >= steps.at(-1)!.kcal / 2)?.at ?? null;

export const MIN_DAYS = 5;
export const SLOT = 30;
export interface UsualCourse {
	days: number;
	/** kcal do danej pory, co SLOT minut od północy: środkowa połowa dni (lo..hi) i mediana */
	slots: { lo: number; mid: number; hi: number }[];
	half: number;
	total: number;
}
const quantile = (sorted: number[], q: number) => {
	const i = (sorted.length - 1) * q;
	const a = sorted[Math.floor(i)];
	return a + (sorted[Math.ceil(i)] - a) * (i % 1);
};
/** Liczą się tylko dni, w których każdy posiłek ma godzinę; przy mniej niż MIN_DAYS nie ma czego nazwać zwykłym dniem. */
export function usualCourse(rows: { date: string; eaten_time: string | null; calories: number | null }[]): UsualCourse | null {
	const days = new Map<string, { at: number | null; kcal: number }[]>();
	for (const r of rows) if ((r.calories ?? 0) > 0) days.set(r.date, [...(days.get(r.date) ?? []), { at: minutes(r.eaten_time), kcal: r.calories! }]);
	const whole = [...days.values()].filter((d) => d.every((m) => m.at != null)) as { at: number; kcal: number }[][];
	if (whole.length < MIN_DAYS) return null;
	const until = (d: { at: number; kcal: number }[], at: number) => d.reduce((s, m) => s + (m.at <= at ? m.kcal : 0), 0);
	const mid = (v: number[]) => quantile(v.sort((a, b) => a - b), 0.5);
	return {
		days: whole.length,
		slots: Array.from({ length: 1440 / SLOT + 1 }, (_, i) => {
			const v = whole.map((d) => until(d, i * SLOT)).sort((a, b) => a - b);
			return { lo: Math.round(quantile(v, 0.25)), mid: Math.round(quantile(v, 0.5)), hi: Math.round(quantile(v, 0.75)) };
		}),
		half: Math.round(mid(whole.map((d) => halfAt(d.sort((a, b) => a.at - b.at).reduce<{ at: number; kcal: number }[]>((a, m) => [...a, { at: m.at, kcal: (a.at(-1)?.kcal ?? 0) + m.kcal }], []))!))),
		total: Math.round(mid(whole.map((d) => until(d, 1440))))
	};
}
/** Zwykła suma do danej minuty, między odczytami co SLOT liniowo. */
export function usualAt(u: UsualCourse, at: number) {
	const i = Math.min(u.slots.length - 1, Math.max(0, at / SLOT));
	const a = u.slots[Math.floor(i)].mid;
	return a + (u.slots[Math.ceil(i)].mid - a) * (i % 1);
}
