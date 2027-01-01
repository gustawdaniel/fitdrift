import { beforeEach, describe, expect, it } from 'vitest';
import { chartDetails, energyOf } from '../chartData';
import { chartRows } from './chartRows';
import { db } from './db';

const TODAY = '2026-12-24';
function eat(o: Record<string, unknown>) {
	const row = { user_id: 1, date: '2026-12-23', name: 'Test', calories: 100, protein: 5, carbs: 10, fat: 4, deleted: 0, eaten_time: '12:30', ...o } as Record<string, string | number | null>;
	const keys = Object.keys(row);
	db().prepare(`INSERT INTO food_logs (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`).run(...keys.map((k) => row[k]));
}
const run = (days = 30) => chartDetails(chartRows(1, TODAY, days), TODAY);
beforeEach(() => void db().exec('DELETE FROM food_logs'));

describe('dane wykresów', () => {
	it('energia z makro i reszta dają razem kcal', () => {
		expect(energyOf(150, 5, 10, 4)).toEqual({ protein: 20, carbs: 40, fat: 36, rest: 54 });
		const e = energyOf(48, 5, 10, 4);
		expect(e.protein + e.carbs + e.fat + e.rest).toBeCloseTo(48);
		expect(e.rest).toBe(0);
	});
	it('zegar pomija wpisy bez godziny, usunięte, cudze i spoza zakresu', () => {
		eat({});
		eat({ eaten_time: null });
		eat({ deleted: 1 });
		eat({ user_id: 2 });
		eat({ date: '2026-10-01' });
		expect(run().meals.map((m) => [m.date, m.at])).toEqual([['2026-12-23', 750]]);
	});
	it('łączy ten sam składnik z różnych posiłków, a ogon zbiera w jedną pozycję', () => {
		const item = (name: string, calories: number) => ({ id: name, name, grams: 100, calories, protein_g: 0, fat_g: 0, carbs_g: calories / 4 });
		eat({ calories: 300, carbs: 75, protein: 0, fat: 0, meta: JSON.stringify({ items: [item('Ryż', 200), item('Sok', 100)] }) });
		eat({ calories: 200, carbs: 50, protein: 0, fat: 0, meta: JSON.stringify({ items: [item('ryż', 200)] }) });
		for (let i = 0; i < 8; i++) eat({ name: `Inne ${i}`, calories: 10 + i, protein: 0, carbs: 0, fat: 0 });
		const { foods } = run();
		expect(foods[0]).toMatchObject({ name: 'Ryż', kcal: 400, times: 2, carbs: 400 });
		expect(foods).toHaveLength(8);
		expect(foods[7].others).toBe(3);
		expect(foods.reduce((s, f) => s + f.kcal, 0)).toBe(500 + 108);
	});
	it('brak wartości to nie zero, a dziś nie wchodzi do średniej', () => {
		eat({ iron: 6, calories: 300 });
		eat({ date: '2026-12-22', calories: 100 });
		eat({ date: TODAY, iron: 50 });
		const of = (key: string) => run().nutrients.find((n) => n.key === key)!;
		expect(of('iron')).toMatchObject({ mean: 3, known: 0.75 });
		expect(of('zinc')).toMatchObject({ mean: null, known: 0 });
	});
	it('puste dane nie wywracają wykresów', () => {
		expect(run()).toMatchObject({ meals: [], foods: [] });
	});
});
