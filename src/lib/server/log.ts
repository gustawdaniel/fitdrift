import { db } from './db';

type Level = 'debug' | 'info' | 'warn' | 'error';

/**
 * Logi strukturalne: jedna linia JSON na stdout (po wdrożeniu zbiera je journald → VictoriaLogs/Dozzle)
 * oraz ostrzeżenia i błędy w tabeli app_errors (podgląd na /errors).
 */
export function log(level: Level, msg: string, fields: Record<string, unknown> = {}): void {
	const entry = { ts: new Date().toISOString(), level, msg, app: 'fitdrift', ...fields };
	const line = JSON.stringify(entry, errorReplacer);
	if (level === 'error') console.error(line);
	else if (level === 'warn') console.warn(line);
	else console.log(line);

	if (level === 'warn' || level === 'error') {
		try {
			saveError(level, msg, fields);
		} catch (e) {
			// zapis do bazy nie może ukryć oryginalnego błędu — tylko odnotuj na stdout
			console.error(JSON.stringify({ ts: new Date().toISOString(), level: 'error', msg: 'log_store_failed', error: String(e) }));
		}
	}
}

function errorReplacer(_key: string, value: unknown) {
	if (value instanceof Error) return { name: value.name, message: value.message, stack: value.stack };
	return value;
}

let tableReady = false;
function saveError(level: Level, msg: string, fields: Record<string, unknown>) {
	if (!tableReady) {
		db().exec(`CREATE TABLE IF NOT EXISTS app_errors (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			ts TEXT NOT NULL,
			level TEXT NOT NULL,
			source TEXT NOT NULL,
			msg TEXT NOT NULL,
			route TEXT,
			status INTEGER,
			detail TEXT
		)`);
		tableReady = true;
	}
	const { source, route, status, ...rest } = fields;
	db()
		.prepare('INSERT INTO app_errors (ts, level, source, msg, route, status, detail) VALUES (?, ?, ?, ?, ?, ?, ?)')
		.run(
			new Date().toISOString(),
			level,
			typeof source === 'string' ? source : 'server',
			msg.slice(0, 500),
			typeof route === 'string' ? route : null,
			typeof status === 'number' ? status : null,
			JSON.stringify(rest, errorReplacer).slice(0, 8000)
		);
	// retencja: ostatnie 2000 wpisów
	db().exec('DELETE FROM app_errors WHERE id <= (SELECT MAX(id) - 2000 FROM app_errors)');
}

export interface AppError {
	id: number;
	ts: string;
	level: string;
	source: string;
	msg: string;
	route: string | null;
	status: number | null;
	detail: string | null;
}

export function recentErrors(limit = 200): AppError[] {
	try {
		return db()
			.prepare('SELECT * FROM app_errors ORDER BY id DESC LIMIT ?')
			.all(limit) as unknown as AppError[];
	} catch {
		return []; // tabela powstaje przy pierwszym błędzie
	}
}
