import { env } from './env';
import { db, localDate } from './db';

/**
 * Dzienny limit analiz AI (Gemini) na konto. Liczy się każde żądanie analizy posiłku:
 * zdjęcie/opis w aplikacji (także auto-akcept w tle) oraz `add_meal` bez wartości i `estimate_meal` w MCP.
 *
 * AI_DAILY_LIMIT  — limit na dobę (Europe/Warsaw); puste lub 0 = bez limitu (domyślne dla instancji prywatnych).
 * UNLIMITED_EMAILS — adresy po przecinku bez limitu; właściciel (OWNER_EMAIL) zawsze bez limitu.
 */
export class QuotaError extends Error {}

function dailyLimit(): number {
	const n = Number(env.AI_DAILY_LIMIT ?? '');
	return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function unlimitedEmails(): Set<string> {
	const list = (env.UNLIMITED_EMAILS ?? '').split(',');
	if (env.OWNER_EMAIL) list.push(env.OWNER_EMAIL);
	return new Set(list.map((e) => e.trim().toLowerCase()).filter(Boolean));
}

export interface Quota {
	unlimited: boolean;
	limit: number;
	used: number;
}

export function aiQuota(userId: number): Quota {
	const limit = dailyLimit();
	const row = db().prepare('SELECT email FROM users WHERE id = ?').get(userId) as { email: string } | undefined;
	const unlimited = limit === 0 || (!!row && unlimitedEmails().has(row.email.toLowerCase()));
	const used = Number(
		(db().prepare('SELECT count FROM ai_usage WHERE user_id = ? AND date = ?').get(userId, localDate()) as { count: number } | undefined)?.count ?? 0
	);
	return { unlimited, limit, used };
}

/** Zużywa jedną analizę albo rzuca QuotaError, gdy limit na dziś jest wyczerpany. */
export function takeAiQuota(userId: number): Quota {
	const q = aiQuota(userId);
	if (!q.unlimited && q.used >= q.limit) {
		throw new QuotaError(
			`Dzienny limit analiz AI (${q.limit}) jest wyczerpany — odnowi się o północy. Posiłek możesz dodać z wyszukiwarki lub kodu kreskowego.`
		);
	}
	db()
		.prepare(
			`INSERT INTO ai_usage (user_id, date, count) VALUES (?, ?, 1)
       ON CONFLICT(user_id, date) DO UPDATE SET count = count + 1`
		)
		.run(userId, localDate());
	return { ...q, used: q.used + 1 };
}

/** Oddaje analizę, gdy żądanie padło po naszej stronie (błąd Gemini, a nie „to nie jedzenie”). */
export function refundAiQuota(userId: number): void {
	db()
		.prepare('UPDATE ai_usage SET count = MAX(count - 1, 0) WHERE user_id = ? AND date = ?')
		.run(userId, localDate());
}
