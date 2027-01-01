import { db } from './db';

const KEY_RE = /^[\w-]{8,80}$/;

/** Klucz z nagłówka Idempotency-Key; null = brak lub nieprawidłowy (wtedy zapis nie jest chroniony). */
export function requestKey(request: Request): string | null {
	const k = request.headers.get('idempotency-key');
	return k && KEY_RE.test(k) ? k : null;
}

/** Zapisana odpowiedź na żądanie z tym kluczem. */
export function remembered<T>(userId: number, key: string | null): T | null {
	if (!key) return null;
	const row = db().prepare('SELECT response FROM idempotency_keys WHERE user_id = ? AND key = ?').get(userId, key) as { response: string } | undefined;
	return row ? (JSON.parse(row.response) as T) : null;
}

/**
 * Wykonuje zapis najwyżej raz dla danego klucza. Zapis i zapamiętana odpowiedź są w jednej transakcji,
 * więc ponowienie po zerwanym połączeniu albo restarcie dostaje ten sam wynik, a nie drugi wpis.
 */
export function once<T>(userId: number, key: string | null, write: () => T): T {
	const d = db();
	d.exec('BEGIN IMMEDIATE');
	try {
		const before = remembered<T>(userId, key);
		const out = before ?? write();
		if (key && !before)
			d.prepare('INSERT INTO idempotency_keys (user_id, key, response, created_at) VALUES (?, ?, ?, ?)').run(userId, key, JSON.stringify(out), new Date().toISOString());
		d.exec('COMMIT');
		return out;
	} catch (err) {
		d.exec('ROLLBACK');
		throw err;
	}
}
