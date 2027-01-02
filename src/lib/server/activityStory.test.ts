import { expect, test } from 'vitest';
import { activityStory, quantile, splitDays } from './activityStory';
import { db, deleteWeight, upsertFitnessHourly, upsertFitnessSession, upsertFitWeight, upsertWeight, weightSeries } from './db';
import { dayChunks, parseHourlySteps } from './googleFit';

test('waga z Google Fit nie nadpisuje ręcznej ani nie przywraca usuniętej', () => {
	upsertWeight(1, '2026-12-01', 80);
	upsertFitWeight(1, '2026-12-01', 90);
	upsertFitWeight(1, '2026-12-02', 81);
	upsertFitWeight(1, '2026-12-02', 82);
	upsertFitWeight(1, '2026-12-03', 83);
	deleteWeight(1, '2026-12-03');
	upsertFitWeight(1, '2026-12-03', 84);
	expect(weightSeries(1)).toEqual([{ date: '2026-12-01', weight: 80 }, { date: '2026-12-02', weight: 82 }].map((r) => expect.objectContaining(r)));
});

test('odcinek przez północ trafia do obu dni czasu warszawskiego', () => {
	expect(splitDays(Date.parse('2026-12-01T22:00:00Z'), Date.parse('2026-12-02T05:30:00Z'))).toEqual([
		{ date: '2026-12-01', from: 1380, to: 1440 },
		{ date: '2026-12-02', from: 0, to: 390 }
	]);
});

test('kwantyl interpoluje', () => expect(quantile([0, 10], 0.25)).toBe(2.5));

test('zdublowana godzina przy zmianie czasu sumuje kroki', () => {
	const b = (iso: string, n: number) => ({ startTimeMillis: String(Date.parse(iso)), dataset: [{ point: [{ value: [{ intVal: n }] }] }] });
	expect(parseHourlySteps([b('2026-10-25T00:00:00Z', 10), b('2026-10-25T01:00:00Z', 5)])).toEqual(new Map([['2026-10-25|2', 15]]));
});

test('średnie pomijają niepełny dzisiejszy dzień, a nakładający się sen nie liczy się podwójnie', () => {
	db();
	upsertFitnessHourly(2, new Map([['2026-12-09|8', 1000], ['2026-12-10|8', 1]]));
	const sleep = (id: string, a: string, b: string, m: number) => upsertFitnessSession(2, { session_id: id, date: '2026-12-09', kind: 'sleep', activity_type: 72, activity_name: 'Sen', name: null, start_at: a, end_at: b, duration_min: m });
	sleep('a', '2026-12-08T22:00:00Z', '2026-12-09T06:00:00Z', 480);
	sleep('b', '2026-12-08T22:00:00Z', '2026-12-09T06:00:00Z', 480);
	const s = activityStory(2, '2026-12-10', 30);
	expect(s.race.days).toBe(1);
	expect(s.race.bands[24][2]).toBe(1000);
	expect(s.week[2].hours[8]).toBe(1000);
	expect(s.sleep.nights).toEqual([{ date: '2026-12-09', from: -60, to: 420, asleep: 480 }]);
});

test('paczki zapytań zawsze zaczynają się o północy, także po zmianie czasu', () => {
	const iso = (c: [number, number][]) => c.map((p) => p.map((ms) => new Date(ms).toISOString().slice(0, 16)));
	expect(iso(dayChunks('2026-10-24', Date.parse('2026-10-27T10:00:00Z')))).toEqual([
		['2026-10-23T22:00', '2026-10-24T22:00'],
		['2026-10-24T22:00', '2026-10-25T23:00'],
		['2026-10-25T23:00', '2026-10-27T10:00']
	]);
	expect(iso(dayChunks('2026-03-29', Date.parse('2026-03-30T10:00:00Z')))[0]).toEqual(['2026-03-28T23:00', '2026-03-29T22:00']);
});
