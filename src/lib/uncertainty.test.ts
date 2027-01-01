import { describe, expect, it } from 'vitest';
import { createNeedle } from './rhoe/needle';
import type { FoodLog } from './types';
import { applyOps, toMeal, type MealOp } from './meal';
import { energyError, estimateError } from './uncertainty';

const entry = (calories: number, meta: unknown) => ({ id: 1, date: '2027-01-01', name: 'Zupa', calories, protein: 10, fat: 10, carbs: 10, quantity: null, units: null, eaten_time: null, meta: JSON.stringify(meta) }) as unknown as FoodLog;

describe('niepewność energii', () => {
	it('zależy od źródła i pewności szacunku, także w starszych wpisach', () => {
		expect(energyError([])).toBe(0);
		for (const [meta, kcal] of [
			[{ source: 'photo', confidence: 'low' }, 200],
			[{ source: 'photo', confidence: 'medium' }, 125],
			[{ source: 'text', confidence: 'medium' }, 100],
			[{ source: 'text', confidence: 'high' }, 75],
			[{ source: 'barcode' }, 35],
			[{ source: 'manual' }, 50],
			[null, 100]
		] as const)
			expect(energyError([entry(500, meta)])).toBeCloseTo(kcal);
		expect(estimateError('photo', 'low', true)).toBe(0.1);
	});
	it('podana waga zmniejsza niepewność, a ilość dobrana przez model nie', () => {
		const m = toMeal(entry(500, { source: 'photo', items: [{ id: 'a', name: 'Ryż', grams: 200, calories: 500, protein_g: 5, fat_g: 5, carbs_g: 5, source: 'ai', error: 0.25 }] }));
		const label = { name: 'Ryż', source: 'off' as const, per100: { kcal: 250, protein: 3, fat: 1, carbs: 28 } };
		const after = (op: MealOp) => applyOps(m, [op]).items.at(-1)!.error;
		expect(after({ op: 'set_quantity', item: 'a', grams: 150 })).toBe(0.1);
		expect(after({ op: 'set_quantity', item: 'a', grams: 150, rough: true })).toBe(0.25);
		expect(after({ op: 'scale', factor: 0.5 })).toBe(0.25);
		expect(after({ op: 'replace', item: 'a', product: label })).toBe(0.25);
		expect(after({ op: 'replace', item: 'a', product: label, grams: 150 })).toBe(0.07);
		expect(after({ op: 'add', product: label, grams: 50 })).toBe(0.07);
	});
	it('składniki posiłku się dodają, a posiłki częściowo znoszą', () => {
		const item = (calories: number, more = {}) => ({ name: 'x', grams: 100, calories, protein_g: 5, fat_g: 5, carbs_g: 5, ...more });
		expect(energyError([entry(500, { source: 'text', confidence: 'medium', items: [item(300), item(200, { error: 0.1 })] })])).toBeCloseTo(80);
		const a = entry(300, { source: 'text' });
		const b = entry(400, { source: 'text' });
		expect(energyError([a, b])).toBeCloseTo(100);
	});
});

describe('wskazówka', () => {
	it('drga w zakresie, częściej bliżej jego górnego końca', () => {
		let s = 7;
		const step = createNeedle(() => (s = (s * 16807) % 2147483647) / 2147483647);
		const xs = Array.from({ length: 30 * 600 }, () => step(1 / 30));
		expect(Math.max(...xs)).toBeLessThanOrEqual(1);
		expect(Math.min(...xs)).toBeGreaterThanOrEqual(-1);
		const part = (f: (x: number) => boolean) => xs.filter(f).length / xs.length;
		expect(part((x) => x > 0)).toBeGreaterThan(0.6);
		expect(part((x) => x < -0.3)).toBeGreaterThan(0.05);
		expect(xs.every(Number.isFinite)).toBe(true);
	});
});
