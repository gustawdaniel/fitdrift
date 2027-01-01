import { expect, test } from 'vitest';
import { addDays, db, deleteWeight, localDate, recordWeighIn, warsawInstant, weightSeries } from './db';

const rows = (uid: number) => db().prepare('SELECT date, measured_at, weight, source, deleted FROM weigh_ins WHERE user_id = ? ORDER BY id').all(uid) as { date: string; measured_at: string | null; weight: number; source: string; deleted: number }[];

test('dwa ważenia jednego dnia zostają osobno, a dzień dostaje ostatnie', () => {
	const today = localDate();
	const before = Date.now();
	recordWeighIn(71, { date: today, weight: 82.74, source: 'web' });
	recordWeighIn(71, { date: today, weight: 81.5, source: 'mcp' });
	const r = rows(71);
	expect(r.map((x) => x.weight)).toEqual([82.74, 81.5]);
	expect(Date.parse(r[0].measured_at!)).toBeGreaterThanOrEqual(before);
	expect(weightSeries(71)).toEqual([expect.objectContaining({ date: today, weight: 81.5 })]);
});

test('wpis wstecz nie udaje znanej godziny, a podana godzina jest zachowana', () => {
	const d = addDays(localDate(), -3);
	recordWeighIn(72, { date: d, weight: 80, source: 'web' });
	recordWeighIn(72, { date: d, weight: 81, measuredAt: warsawInstant(d, '7:05'), source: 'web' });
	expect(rows(72).map((x) => x.measured_at)).toEqual([null, warsawInstant(d, '07:05')]);
});

test('czas warszawski: lato, zima, nieistniejąca godzina i śmieci', () => {
	expect(warsawInstant('2026-07-01', '12:00')).toBe('2026-07-01T10:00:00.000Z');
	expect(warsawInstant('2026-12-01', '12:00')).toBe('2026-12-01T11:00:00.000Z');
	expect(warsawInstant('2026-03-29', '02:30')).toBeNull();
	expect(warsawInstant('2026-07-01', '25:00')).toBeNull();
});

test('usunięcie wagi dnia oznacza też ważenia', () => {
	const today = localDate();
	recordWeighIn(73, { date: today, weight: 80, source: 'web' });
	expect(deleteWeight(73, today)).toBe(true);
	expect(rows(73)[0].deleted).toBe(1);
});
