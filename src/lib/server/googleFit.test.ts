import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, deleteUserData, fitnessPointsRange, fitnessPointTypes, fitnessRange, weightSeries } from './db';
import { extractDailyWeights, GOOGLE_FIT_SCOPES, googleFitStatus, parseAggregateBuckets, startGoogleFitJob, syncGoogleFitWeights } from './googleFit';

let uid: number;

beforeEach(() => {
	expect(process.env.FITDRIFT_DB).toBe(':memory:');
	const d = db();
	for (const t of ['users', 'weights', 'google_fit_tokens', 'fitness_daily', 'fitness_sessions', 'fitness_samples', 'fitness_series']) d.exec(`DELETE FROM ${t}`);
	uid = Number(
		d.prepare('INSERT INTO users (google_sub, email, name, created_at) VALUES (?, ?, ?, ?)').run('sub-fit', 'fit@example.com', 'Fit User', new Date().toISOString()).lastInsertRowid
	);
	process.env.GOOGLE_CLIENT_ID = 'test-client-id';
	process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret';
});

afterEach(() => {
	vi.restoreAllMocks();
});

const ns = (iso: string) => `${BigInt(Date.parse(iso)) * 1_000_000n}`;

describe('Google Fit sync', () => {
	it('wybiera najnowszy pomiar wagi z każdego dnia i filtruje nieprawidłowe wartości', () => {
		const daily = extractDailyWeights([
			{ endTimeNanos: ns('2026-12-30T07:00:00Z'), value: [{ fpVal: 78.44 }] },
			{ endTimeNanos: ns('2026-12-30T19:00:00Z'), value: [{ fpVal: 79.16 }] },
			{ endTimeNanos: ns('2026-12-31T23:30:00Z'), value: [{ fpVal: 78.8 }] }, // 00:30 w Europe/Warsaw -> 2027-01-01
			{ endTimeNanos: ns('2026-12-29T10:00:00Z'), value: [{ fpVal: 5 }] }
		]);
		expect(Object.fromEntries(daily)).toEqual({
			'2026-12-30': 79.2,
			'2027-01-01': 78.8
		});
	});

	it('parsuje kubełki aggregate: kroki, spalone kcal, tętno, % tłuszczu, ciśnienie, SpO2 i sen', () => {
		const start = Date.parse('2026-12-30T23:00:00Z'); // 00:00 Europe/Warsaw 2026-12-31
		const end = Date.parse('2026-12-31T23:00:00Z');
		const parsed = parseAggregateBuckets([
			{
				startTimeMillis: String(start),
				endTimeMillis: String(end),
				dataset: [
					{
						point: [
							{ dataTypeName: 'com.google.step_count.delta', value: [{ intVal: 9420 }] },
							{ dataTypeName: 'com.google.calories.expended', value: [{ fpVal: 2450.66 }] },
							{ dataTypeName: 'com.google.distance.delta', value: [{ fpVal: 6812.3 }] },
							{ dataTypeName: 'com.google.active_minutes', value: [{ intVal: 52 }] },
							{ dataTypeName: 'com.google.heart_minutes.summary', value: [{ fpVal: 34.5 }] },
							{ dataTypeName: 'com.google.body.fat.percentage.summary', value: [{ fpVal: 18.42 }] },
							{ dataTypeName: 'com.google.heart_rate.summary', value: [{ fpVal: 66.2 }, { fpVal: 148 }, { fpVal: 51 }] },
							{ dataTypeName: 'com.google.oxygen_saturation.summary', value: [{ fpVal: 98.1 }] },
							{ dataTypeName: 'com.google.blood_pressure.summary', value: [{ fpVal: 118 }, { fpVal: 122 }, { fpVal: 114 }, { fpVal: 76 }] },
							{ dataTypeName: 'com.google.sleep.segment', startTimeNanos: ns('2026-12-30T22:30:00Z'), endTimeNanos: ns('2026-12-31T06:00:00Z'), value: [{ intVal: 2 }] }
						]
					}
				]
			}
		]);
		expect(parsed.get('2026-12-31')).toEqual({
			steps: 9420,
			calories_expended: 2450.7,
			distance_m: 6812.3,
			active_minutes: 52,
			heart_points: 34.5,
			body_fat_pct: 18.4,
			hr_avg: 66.2,
			hr_max: 148,
			hr_min: 51,
			spo2_avg: 98.1,
			bp_sys: 118,
			bp_dia: 76,
			sleep_minutes: 450
		});
	});

	it('synchronizuje wagę, metryki dzienne oraz sesje treningowe i snu', async () => {
		db()
			.prepare('INSERT INTO google_fit_tokens (user_id, refresh_token, access_token, expires_at, scopes, connected_at) VALUES (?, ?, ?, ?, ?, ?)')
			.run(uid, 'ref-1', 'old-acc', Date.now() - 10_000, GOOGLE_FIT_SCOPES.join(' '), new Date().toISOString());

		vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
			const url = String(input);
			if (url.includes('oauth2.googleapis.com/token')) {
				return new Response(JSON.stringify({ access_token: 'fresh-acc', expires_in: 3600 }), { status: 200 });
			}
			if (url.endsWith('/dataSources')) {
				return new Response(
					JSON.stringify({
						dataSource: [
							{ dataStreamId: 'derived:com.google.weight:com.google.android.gms:merge_weight', dataType: { name: 'com.google.weight' } },
							{ dataStreamId: 'derived:com.google.step_count.delta:com.google.android.gms:estimated_steps', dataType: { name: 'com.google.step_count.delta' } },
							{ dataStreamId: 'raw:com.google.body.fat.percentage:scale', dataType: { name: 'com.google.body.fat.percentage' } }
						]
					}),
					{ status: 200 }
				);
			}
			if (url.includes('merge_weight')) {
				return new Response(JSON.stringify({ point: [{ startTimeNanos: ns('2026-12-31T08:00:00Z'), endTimeNanos: ns('2026-12-31T08:00:00Z'), value: [{ fpVal: 75.34 }] }] }), { status: 200 });
			}
			if (url.includes('estimated_steps')) {
				return new Response(JSON.stringify({ point: [{ startTimeNanos: ns('2026-12-31T08:00:00Z'), endTimeNanos: ns('2026-12-31T08:15:00Z'), value: [{ intVal: 1200 }] }] }), { status: 200 });
			}
			if (url.includes('body.fat.percentage')) {
				return new Response(JSON.stringify({ point: [{ startTimeNanos: ns('2026-12-31T08:00:00Z'), endTimeNanos: ns('2026-12-31T08:00:00Z'), value: [{ fpVal: 17.8 }] }] }), { status: 200 });
			}
			if (url.includes('dataset:aggregate')) {
				return new Response(
					JSON.stringify({
						bucket: [
							{
								startTimeMillis: String(Date.parse('2026-12-30T23:00:00Z')),
								endTimeMillis: String(Date.parse('2026-12-31T23:00:00Z')),
								dataset: [
									{
										point: [
											{ dataTypeName: 'com.google.step_count.delta', value: [{ intVal: 11200 }] },
											{ dataTypeName: 'com.google.body.fat.percentage.summary', value: [{ fpVal: 17.8 }] }
										]
									}
								]
							}
						]
					}),
					{ status: 200 }
				);
			}
			if (url.includes('/sessions')) {
				return new Response(
					JSON.stringify({
						session: [
							{ id: 'run-1', name: 'Poranny bieg', activityType: 8, startTimeMillis: String(Date.parse('2026-12-31T06:00:00Z')), endTimeMillis: String(Date.parse('2026-12-31T06:45:00Z')) },
							{ id: 'sleep-1', activityType: 72, startTimeMillis: String(Date.parse('2026-12-30T22:00:00Z')), endTimeMillis: String(Date.parse('2026-12-31T05:30:00Z')) }
						]
					}),
					{ status: 200 }
				);
			}
			return new Response('unexpected', { status: 500 });
		});

		const res = await syncGoogleFitWeights(uid, 30);
		expect(res.weights).toBe(1);
		expect(res.days).toBe(1);
		expect(res.sessions).toBe(2);
		expect(res.points).toBe(3);
		expect(weightSeries(uid)).toEqual([{ date: '2026-12-31', weight: 75.3 }]);

		const fit = fitnessRange(uid, '2026-12-01', '2027-01-01');
		expect(fit.daily[0]).toMatchObject({ date: '2026-12-31', steps: 11200, body_fat_pct: 17.8, sleep_minutes: 450 });
		expect(fit.sessions).toHaveLength(2);
		expect(fit.sessions.find((s) => s.session_id === 'run-1')).toMatchObject({ kind: 'workout', activity_name: 'Bieganie', duration_min: 45 });
		expect(fitnessPointTypes(uid)).toHaveLength(3);
		expect(fitnessPointsRange(uid, '2026-12-01', '2027-01-01', 'com.google.body.fat.percentage')).toHaveLength(1);
		expect(googleFitStatus(uid)).toMatchObject({ connected: true, needs_upgrade: false, counts: { weights: 1, days: 1, sessions: 2, points: 3 } });
	});

	it('pobieranie w tle: jedno naraz, a błąd trafia do statusu', async () => {
		const other = 987654;
		const job = startGoogleFitJob(other, 'history')!;
		expect(job.state).toBe('running');
		expect(startGoogleFitJob(other, 'sync')).toBeNull();
		await vi.waitFor(() => expect(googleFitStatus(other).job).toMatchObject({ id: job.id, state: 'failed', error: 'Google Fit nie jest połączone.' }));
		expect(startGoogleFitJob(other, 'sync')).not.toBeNull();
	});

	it('zapisuje czytelny błąd przy invalid_grant i czyści wszystkie tabele przy deleteUserData', async () => {
		db()
			.prepare('INSERT INTO google_fit_tokens (user_id, refresh_token, connected_at) VALUES (?, ?, ?)')
			.run(uid, 'bad-ref', new Date().toISOString());
		vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 }));

		await expect(syncGoogleFitWeights(uid, 7)).rejects.toThrow('wygasło');
		expect(googleFitStatus(uid).last_error).toContain('wygasło');

		deleteUserData(uid);
		expect(googleFitStatus(uid).connected).toBe(false);
	});
});
