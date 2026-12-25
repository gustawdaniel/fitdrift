import { json } from '@sveltejs/kit';
import { insights } from '../../../lib/server/insights';

/**
 * Insighty M5.2–M5.4 dla zalogowanego użytkownika. `days` 1–365 (domyślnie 30), `limit` 1–50 (domyślnie 10).
 * `weekday_patterns` liczy się z co najmniej 90 dni; faktyczne okno jest w `weekday_patterns.window`.
 */
export async function GET({ url, locals }) {
	const days = Math.min(365, Math.max(1, Math.trunc(Number(url.searchParams.get('days')) || 30)));
	const limit = Math.min(50, Math.max(1, Math.trunc(Number(url.searchParams.get('limit')) || 10)));
	return json(insights(locals.user!.id, days, limit));
}
