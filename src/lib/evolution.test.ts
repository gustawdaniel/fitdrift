import { expect, test } from 'vitest';
import { adequacy, mixDays, nutrientCourse, sample, smoothMix, timeTicks } from './evolution';
import { depthOf, LONG, rotate } from './components/charts/space';

const day = (n: number) => `2026-12-${String(n).padStart(2, '0')}`;

test('udziały makr sumują się do 1, a dziś i puste dni odpadają', () => {
	const d = (date: string, protein: number, entries = 1) => ({ date, protein, carbs: 10, fat: 10, entries });
	const out = mixDays([d(day(1), 10), d(day(2), 10, 0), d(day(3), 10)], day(3));
	expect(out.map((p) => p.date)).toEqual([day(1)]);
	expect(out[0].v.reduce((a, b) => a + b)).toBeCloseTo(1);
});

test('linia to średnia z 7 dni i kończy się ostatniego dnia', () => {
	const pts = Array.from({ length: 10 }, (_, i) => ({ date: day(i + 1), v: [i / 10, 1 - i / 10, 0] as [number, number, number] }));
	const s = smoothMix(pts);
	expect(s).toHaveLength(8);
	expect(s[7].date).toBe(day(10));
	expect(s[7].v[0]).toBeCloseTo(0.6); // dni 4–10: (0,3+…+0,9)/7
	expect(smoothMix(pts.slice(0, 2))).toEqual([]);
});

test('brak danych o składniku to null, nie zero', () => {
	const days = [1, 2, 3].map((n) => ({ date: day(n), kcal: 1000, sum: { iron: 7, zinc: 1 }, known: { iron: 1000, zinc: 100 } }));
	const out = nutrientCourse(days, [{ key: 'iron', ref: 14 }, { key: 'zinc', ref: 10 }, { key: 'vit_c', ref: 80 }]);
	expect(out).toEqual([{ date: day(3), part: [0.5, null, null], known: [1, 0.1, 0] }]);
	expect(nutrientCourse([], [{ key: 'iron', ref: 14 }])).toEqual([]);
});

test('próbkowanie zachowuje końce, a limit ocenia się odwrotnie', () => {
	expect(sample(100, 5)).toEqual([0, 25, 50, 74, 99]);
	expect([adequacy(0.5, false), adequacy(0.5, true), adequacy(1.5, true)]).toEqual([0.5, 1, 0.5]);
	expect(timeTicks('2026-10-15', '2027-01-01').map((t) => t.date)).toEqual(['2026-11-01', '2026-12-01', '2027-01-01']);
});

test('kamera: z przodu widać czysty przekrój, z boku czas biegnie w prawo', () => {
	expect(rotate([0.3, 0.2, 1], { yaw: 0, pitch: 0 }).slice(0, 2)).toEqual([0.3, 0.2]);
	expect(rotate([0, 0, 1], { yaw: Math.PI / 2, pitch: 0 })[0]).toBeCloseTo(1);
	expect(depthOf(day(1), day(1), day(3))).toBe(-LONG / 2);
	expect(depthOf(day(2), day(1), day(3))).toBeCloseTo(0);
});
