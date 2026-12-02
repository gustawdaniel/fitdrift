import { json } from '@sveltejs/kit';
import { insights } from '../../../lib/server/insights';

/** Insighty M5.2/M5.3 dla zalogowanego użytkownika. `days` 1–365 (domyślnie 30), `limit` 1–50 (domyślnie 10). */
export async function GET({ url, locals }) {
	const days = Math.min(365, Math.max(1, Number(url.searchParams.get('days')) || 30));
	const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit')) || 10));
	return json(insights(locals.user!.id, days, limit));
}
