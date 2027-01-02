import type { DatabaseSync } from 'node:sqlite';

/**
 * Surowe pomiary z Google Fit w zwięzłym, bezstratnym zapisie: typ i źródło trzymamy raz na serię,
 * czas jako liczbę nanosekund, a pojedynczą wartość jako liczbę (INTEGER = intVal, REAL = fpVal).
 * Złożone wartości (np. posiłki) zostają JSON-em. Pomijamy tylko puste `mapVal: []`, które nic nie znaczą.
 */
export interface FitnessPoint {
	data_type: string;
	data_source: string;
	start_ns: string;
	end_ns: string;
	value: unknown;
}
export type Stored = number | bigint | string;

export function createPointTables(d: DatabaseSync): void {
	d.exec(`CREATE TABLE IF NOT EXISTS fitness_series (
		id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, data_type TEXT NOT NULL, data_source TEXT NOT NULL,
		UNIQUE (user_id, data_type, data_source)
	)`);
	// `v` celowo bez typu: kolumna z typem zamieniałaby liczby całkowite na zmiennoprzecinkowe lub odwrotnie
	d.exec(`CREATE TABLE IF NOT EXISTS fitness_samples (
		series INTEGER NOT NULL, end_ns INTEGER NOT NULL, dur_ns INTEGER NOT NULL, v,
		PRIMARY KEY (series, end_ns, dur_ns)
	) WITHOUT ROWID`);
}

const slim = (v: unknown): unknown =>
	Array.isArray(v)
		? v.map(slim)
		: v && typeof v === 'object'
			? Object.fromEntries(Object.entries(v).filter(([k, x]) => !(k === 'mapVal' && Array.isArray(x) && !x.length)).map(([k, x]) => [k, slim(x)]))
			: v;

export function encodeValue(value: unknown): Stored {
	const v = slim(value);
	if (Array.isArray(v) && v.length === 1 && v[0] && typeof v[0] === 'object') {
		const [[key, x], ...rest] = [...Object.entries(v[0]), ['', null]] as [string, unknown][];
		if (rest.length === 1) {
			if (key === 'intVal' && Number.isSafeInteger(x)) return BigInt(x as number);
			if (key === 'fpVal' && typeof x === 'number' && Number.isFinite(x)) return x;
		}
	}
	return JSON.stringify(v);
}
/** Odwrotność encodeValue; `kind` to typeof() z SQLite. */
export const decodeValue = (v: Stored, kind: string): unknown => (kind === 'text' ? JSON.parse(String(v)) : [kind === 'integer' ? { intVal: Number(v) } : { fpVal: Number(v) }]);

/** Zapis bez własnej transakcji. */
export function pointWriter(d: DatabaseSync, userId: number): (p: FitnessPoint) => void {
	const find = d.prepare('SELECT id FROM fitness_series WHERE user_id = ? AND data_type = ? AND data_source = ?');
	const add = d.prepare('INSERT INTO fitness_series (user_id, data_type, data_source) VALUES (?, ?, ?)');
	const put = d.prepare('INSERT INTO fitness_samples (series, end_ns, dur_ns, v) VALUES (?, ?, ?, ?) ON CONFLICT(series, end_ns, dur_ns) DO UPDATE SET v = excluded.v');
	const ids = new Map<string, number>();
	return (p) => {
		const key = `${p.data_type}\n${p.data_source}`;
		let id = ids.get(key);
		if (id == null) {
			id = (find.get(userId, p.data_type, p.data_source) as { id: number } | undefined)?.id ?? Number(add.run(userId, p.data_type, p.data_source).lastInsertRowid);
			ids.set(key, id);
		}
		const end = BigInt(p.end_ns);
		put.run(BigInt(id), end, end - BigInt(p.start_ns), encodeValue(p.value));
	};
}

interface OldRow { user_id: number; data_type: string; data_source: string; start_ns: string; end_ns: string; value_json: string }

/**
 * Przenosi starą tabelę fitness_points. Usuwa ją dopiero, gdy każdy wiersz odczytany z nowego zapisu
 * jest identyczny ze starym; inaczej wycofuje wszystko i zostawia dane nietknięte.
 */
export function migratePoints(d: DatabaseSync): number {
	const exists = () => d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'fitness_points'").get();
	if (!exists()) return 0;
	let rows = 0;
	d.exec('BEGIN IMMEDIATE');
	try {
		if (!exists()) {
			d.exec('ROLLBACK');
			return 0;
		}
		const writers = new Map<number, (p: FitnessPoint) => void>();
		const old = () => d.prepare('SELECT user_id, data_type, data_source, start_ns, end_ns, value_json FROM fitness_points').iterate() as unknown as Iterable<OldRow>;
		for (const r of old()) {
			let write = writers.get(r.user_id);
			if (!write) writers.set(r.user_id, (write = pointWriter(d, r.user_id)));
			write({ ...r, value: JSON.parse(r.value_json) });
			rows++;
		}
		const back = d.prepare(`SELECT p.v, typeof(p.v) AS kind FROM fitness_samples p JOIN fitness_series s ON s.id = p.series
			WHERE s.user_id = ? AND s.data_type = ? AND s.data_source = ? AND p.end_ns = ? AND p.dur_ns = ?`);
		for (const r of old()) {
			const n = back.get(r.user_id, r.data_type, r.data_source, BigInt(r.end_ns), BigInt(r.end_ns) - BigInt(r.start_ns)) as { v: Stored; kind: string } | undefined;
			if (!n || JSON.stringify(decodeValue(n.v, n.kind)) !== JSON.stringify(slim(JSON.parse(r.value_json)))) throw new Error(`niezgodny pomiar ${r.data_type} ${r.end_ns}`);
		}
		d.exec('DROP TABLE fitness_points');
		d.exec('COMMIT');
	} catch (err) {
		d.exec('ROLLBACK');
		console.error('Migracja pomiarów Google Fit wycofana:', err);
		return 0;
	}
	// oddaje miejsce po starej tabeli
	if (rows) d.exec('VACUUM');
	return rows;
}
