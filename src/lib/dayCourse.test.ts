import { describe, expect, it } from 'vitest';
import { dayCourse, halfAt, usualAt, usualCourse } from './dayCourse';
import type { FoodLog } from './types';

const meal = (eaten_time: string | null, calories: number | null, date = '2026-12-30') => ({ id: 1, date, name: 'Zupa', calories, protein: 10, fat: 10, carbs: 20, quantity: null, units: null, eaten_time, meta: '{"source":"text"}' }) as unknown as FoodLog;

describe('przebieg dnia', () => {
	it('sumuje po kolei, łączy tę samą minutę i liczy posiłki bez godziny', () => {
		const { steps, untimed } = dayCourse([meal('19:00', 400), meal('08:00', 300), meal('08:00', 100), meal(null, 500)]);
		expect(steps.map((s) => [s.at, s.kcal])).toEqual([[480, 400], [1140, 800]]);
		expect(steps[0].meals).toHaveLength(2);
		expect(untimed).toBe(1);
		const s = steps[1];
		expect(s.protein + s.carbs + s.fat + s.rest).toBeCloseTo(800);
		expect(s.error).toBeCloseTo(Math.hypot(60, 20, 80));
		expect(halfAt(steps)).toBe(480);
		expect(halfAt([])).toBeNull();
	});
	it('zwykły dzień pomija dni bez godzin i wymaga pięciu dni', () => {
		const day = (n: number, lunch: string | null) => [meal('08:00', 500, `2026-12-0${n}`), meal(lunch, 1000 + n * 100, `2026-12-0${n}`)];
		expect(usualCourse([1, 2, 3, 4].flatMap((n) => day(n, '13:00')))).toBeNull();
		expect(usualCourse([...[1, 2, 3, 4].flatMap((n) => day(n, '13:00')), ...day(5, null)])).toBeNull();
		const u = usualCourse([1, 2, 3, 4, 5].flatMap((n) => day(n, '13:00')))!;
		expect(u).toMatchObject({ days: 5, total: 1800, half: 780 });
		expect(u.slots[0]).toEqual({ lo: 0, mid: 0, hi: 0 });
		expect(u.slots[48]).toEqual({ lo: 1700, mid: 1800, hi: 1900 });
		expect(usualAt(u, 720)).toBe(500);
		expect(usualAt(u, 2000)).toBe(1800);
	});
});
