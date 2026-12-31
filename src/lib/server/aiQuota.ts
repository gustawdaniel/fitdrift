import { createHash } from 'node:crypto';
import { env } from './env';
import { db, localDate } from './db';
import { notifyGlobalQuotaHit } from './notify';

/**
 * Dzienny limit analiz AI (Gemini) na konto. Liczy się każde żądanie analizy posiłku:
 * zdjęcie/opis w aplikacji (także auto-akcept w tle) oraz `add_meal` bez wartości i `estimate_meal` w MCP.
 *
 * AI_DAILY_LIMIT        — limit na konto / dobę (Europe/Warsaw); puste lub 0 = bez limitu.
 * AI_GLOBAL_DAILY_LIMIT — bezpiecznik dla wszystkich kont spoza UNLIMITED_EMAILS łącznie;
 *                         domyślnie 200 (gdy AI_DAILY_LIMIT > 0), 0 = wyłączony.
 * UNLIMITED_EMAILS      — adresy po przecinku bez limitu; właściciel (OWNER_EMAIL) zawsze bez limitu.
 */
export class QuotaError extends Error {}

const DEFAULT_GLOBAL_LIMIT = 200;
let notifiedGlobalDate = '';

function dailyLimit(): number {
	const n = Number(env.AI_DAILY_LIMIT ?? '');
	return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function globalDailyLimit(): number {
	const raw = env.AI_GLOBAL_DAILY_LIMIT?.trim();
	if (raw === undefined || raw === '') return dailyLimit() > 0 ? DEFAULT_GLOBAL_LIMIT : 0;
	const n = Number(raw);
	return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function unlimitedEmails(): Set<string> {
	const list = (env.UNLIMITED_EMAILS ?? '').split(',');
	if (env.OWNER_EMAIL) list.push(env.OWNER_EMAIL);
	return new Set(list.map((e) => e.trim().toLowerCase()).filter(Boolean));
}

const subjectHash = (sub: string) => createHash('sha256').update(sub).digest('hex');

export interface Quota {
	unlimited: boolean;
	limit: number;
	used: number;
}

function userIdentity(userId: number): { email: string; subHash: string | null } | undefined {
	const row = db().prepare('SELECT email, google_sub FROM users WHERE id = ?').get(userId) as
		| { email: string; google_sub: string | null }
		| undefined;
	if (!row) return undefined;
	return { email: row.email, subHash: row.google_sub ? subjectHash(row.google_sub) : null };
}

export function aiQuota(userId: number): Quota {
	const limit = dailyLimit();
	const today = localDate();
	const id = userIdentity(userId);
	const unlimited = limit === 0 || (!!id && unlimitedEmails().has(id.email.toLowerCase()));
	const userUsed = Number(
		(db().prepare('SELECT count FROM ai_usage WHERE user_id = ? AND date = ?').get(userId, today) as { count: number } | undefined)?.count ?? 0
	);
	const subUsed = id?.subHash
		? Number(
				(
					db()
						.prepare('SELECT count FROM ai_subject_usage WHERE subject_hash = ? AND date = ?')
						.get(id.subHash, today) as { count: number } | undefined
				)?.count ?? 0
			)
		: 0;
	return { unlimited, limit, used: Math.max(userUsed, subUsed) };
}

/** Zużywa jedną analizę albo rzuca QuotaError, gdy limit na dziś jest wyczerpany. */
export function takeAiQuota(userId: number): Quota {
	const today = localDate();
	const q = aiQuota(userId);
	const id = userIdentity(userId);
	if (!q.unlimited) {
		if (q.used >= q.limit) {
			throw new QuotaError(
				`Dzienny limit analiz AI (${q.limit}) jest wyczerpany — odnowi się o północy. Posiłek możesz dodać z wyszukiwarki lub kodu kreskowego.`
			);
		}
		const globalLimit = globalDailyLimit();
		if (globalLimit > 0) {
			const globalUsed = Number(
				(db().prepare('SELECT COALESCE(SUM(count), 0) AS total FROM ai_subject_usage WHERE date = ?').get(today) as { total: number })
					.total
			);
			if (globalUsed >= globalLimit) {
				if (notifiedGlobalDate !== today) {
					notifiedGlobalDate = today;
					notifyGlobalQuotaHit(globalLimit);
				}
				throw new QuotaError(
					'Dzienna pula analiz AI w aplikacji została chwilowo wyczerpana — spróbuj ponownie jutro lub użyj wyszukiwarki / kodu kreskowego.'
				);
			}
		}
	}
	db()
		.prepare(
			`INSERT INTO ai_usage (user_id, date, count) VALUES (?, ?, 1)
       ON CONFLICT(user_id, date) DO UPDATE SET count = count + 1`
		)
		.run(userId, today);
	if (!q.unlimited && id?.subHash) {
		db()
			.prepare(
				`INSERT INTO ai_subject_usage (subject_hash, date, count) VALUES (?, ?, 1)
         ON CONFLICT(subject_hash, date) DO UPDATE SET count = count + 1`
			)
			.run(id.subHash, today);
		// retencja 1 dzień: po północy stare hashe znikają (brak gromadzenia danych historycznych)
		db().prepare('DELETE FROM ai_subject_usage WHERE date < ?').run(today);
	}
	return { ...q, used: q.used + 1 };
}

/** Oddaje analizę, gdy żądanie padło po naszej stronie (błąd Gemini, a nie „to nie jedzenie”). */
export function refundAiQuota(userId: number): void {
	const today = localDate();
	db()
		.prepare('UPDATE ai_usage SET count = MAX(count - 1, 0) WHERE user_id = ? AND date = ?')
		.run(userId, today);
	const id = userIdentity(userId);
	if (id?.subHash) {
		db()
			.prepare('UPDATE ai_subject_usage SET count = MAX(count - 1, 0) WHERE subject_hash = ? AND date = ?')
			.run(id.subHash, today);
	}
}
