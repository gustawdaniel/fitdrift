import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { createPointTables, decodeValue, encodeValue, migratePoints, type Stored } from './fitnessPoints';

const OLD = `CREATE TABLE fitness_points (user_id INTEGER, data_type TEXT, data_source TEXT, start_ns TEXT, end_ns TEXT, date TEXT, value_json TEXT,
	PRIMARY KEY (user_id, data_type, data_source, start_ns, end_ns))`;
const setup = (rows: [number, string, string, string, string, string][]) => {
	const d = new DatabaseSync(':memory:');
	d.exec(OLD);
	createPointTables(d);
	for (const [u, t, s, a, b, v] of rows) d.prepare('INSERT INTO fitness_points VALUES (?, ?, ?, ?, ?, ?, ?)').run(u, t, s, a, b, '2026-01-01', v);
	return d;
};
const meal = '[{"mapVal":[{"key":"protein","value":{"fpVal":12.5}}]},{"intVal":3,"mapVal":[]},{"stringVal":"Jabłko","mapVal":[]}]';

describe('zwięzły zapis pomiarów', () => {
	it('odróżnia intVal od fpVal, także dla równych liczb', () => {
		expect(encodeValue([{ intVal: 5, mapVal: [] }])).toBe(5n);
		expect(encodeValue([{ fpVal: 5, mapVal: [] }])).toBe(5);
		expect(encodeValue([])).toBe('[]');
		expect(encodeValue([{}])).toBe('[{}]');
	});

	it('przenosi stare pomiary bez strat: nanosekundy, zera, dwa źródła, dwóch użytkowników i złożone wartości', () => {
		const d = setup([
			[1, 'steps', 'a', '1767225600000000001', '1767225600000000002', '[{"intVal":0,"mapVal":[]}]'],
			[1, 'steps', 'a', '1767225600000000000', '1767225600000000002', '[{"intVal":7,"mapVal":[]}]'],
			[1, 'steps', 'b', '1767225600000000001', '1767225600000000002', '[{"fpVal":7,"mapVal":[]}]'],
			[2, 'steps', 'a', '1767225600000000001', '1767225600000000002', '[{"fpVal":0.1,"mapVal":[]}]'],
			[1, 'meal', 'a', '1767225600000000000', '1767225600000000000', meal]
		]);
		expect(migratePoints(d)).toBe(5);
		const stmt = d.prepare('SELECT s.user_id AS u, s.data_source AS src, CAST(p.end_ns - p.dur_ns AS TEXT) AS start, p.v, typeof(p.v) AS kind FROM fitness_samples p JOIN fitness_series s ON s.id = p.series');
		const rows = (stmt.all() as { u: number; src: string; start: string; v: Stored; kind: string }[]).map((r) => [r.u, r.src, r.start, JSON.stringify(decodeValue(r.v, r.kind))]);
		expect(rows).toHaveLength(5);
		expect(rows).toEqual(
			expect.arrayContaining([
				[1, 'a', '1767225600000000001', '[{"intVal":0}]'],
				[1, 'a', '1767225600000000000', '[{"intVal":7}]'],
				[1, 'b', '1767225600000000001', '[{"fpVal":7}]'],
				[2, 'a', '1767225600000000001', '[{"fpVal":0.1}]'],
				[1, 'a', '1767225600000000000', '[{"mapVal":[{"key":"protein","value":{"fpVal":12.5}}]},{"intVal":3},{"stringVal":"Jabłko"}]']
			])
		);
		expect(migratePoints(d)).toBe(0);
	});

	it('przy uszkodzonym wierszu niczego nie usuwa', () => {
		const d = setup([[1, 'steps', 'a', '1', '2', '[{"intVal":1}]'], [1, 'steps', 'a', '3', '4', 'zepsute']]);
		expect(migratePoints(d)).toBe(0);
		expect(d.prepare('SELECT COUNT(*) AS n FROM fitness_points').get()).toEqual({ n: 2 });
		expect(d.prepare('SELECT COUNT(*) AS n FROM fitness_samples').get()).toEqual({ n: 0 });
	});
});
