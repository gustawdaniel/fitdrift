import { describe, expect, it } from 'vitest';
import { mondayOf, shiftDate, weekSummary, type DaySum } from './week';

const day = (date: string, kcal: number, protein: number, entries = 1): DaySum => ({ date, kcal, protein, carbs: 200, fat: 60, entries });
const T = { kcal: 2000, protein: 100, carbs: null, fat: 70 };

describe('tydzień w dzienniku', () => {
	it('zaczyna się w poniedziałek, także na przełomie roku i w niedzielę', () => {
		expect(mondayOf('2027-01-01')).toBe('2026-12-28');
		expect(mondayOf('2027-01-03')).toBe('2026-12-28');
		expect(mondayOf('2027-01-04')).toBe('2027-01-04');
		expect(shiftDate('2026-12-28', 7)).toBe('2027-01-04');
	});
	it('pusty i dzisiejszy dzień nie psują średniej', () => {
		const s = weekSummary([day('2026-12-28', 1800, 120), day('2026-12-29', 0, 0, 0), day('2026-12-30', 2200, 80), day('2026-12-31', 300, 10)], T, '2026-12-31')!;
		expect(s.metrics[0]).toEqual({ key: 'kcal', avg: 2000, ok: 1 });
		expect(s.metrics[1]).toEqual({ key: 'protein', avg: 100, ok: 1 });
		expect(s.metrics[2].ok).toBeNull();
		expect(s).toMatchObject({ of: 2, all: 1, onlyToday: false });
	});
	it('sam dzisiejszy dzień pokazuje swoje sumy, ale nie ocenia celów', () => {
		expect(weekSummary([day('2027-01-04', 900, 40)], T, '2027-01-04')).toMatchObject({ onlyToday: true, of: 0, all: 0, metrics: [{ avg: 900 }, {}, {}, {}] });
	});
	it('tydzień bez wpisów nie ma podsumowania', () => {
		expect(weekSummary([day('2026-12-28', 0, 0, 0)], T, '2027-01-04')).toBeNull();
	});
});
