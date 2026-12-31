import { json } from '@sveltejs/kit';
import { log } from '../../../lib/server/log';

const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 20;
const buckets = new Map<number, number[]>();

function allowLog(userId: number): boolean {
	const now = Date.now();
	if (buckets.size > 1000) {
		for (const [k, ts] of buckets) {
			if (!ts.length || now - ts[ts.length - 1] >= WINDOW_MS) buckets.delete(k);
		}
	}
	const recent = (buckets.get(userId) ?? []).filter((t) => now - t < WINDOW_MS);
	if (recent.length >= MAX_PER_WINDOW) {
		buckets.set(userId, recent);
		return false;
	}
	recent.push(now);
	buckets.set(userId, recent);
	return true;
}

/** Przyjmuje błędy z przeglądarki (window.onerror, unhandledrejection, nieudane wywołania API). */
export async function POST({ request, locals }) {
	const uid = locals.user!.id;
	if (!allowLog(uid)) {
		return json({ error: 'Zbyt wiele zgłoszeń.' }, { status: 429 });
	}
	let body: Record<string, unknown>;
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Nieprawidłowy JSON.' }, { status: 400 });
	}
	const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : undefined);
	log(body.level === 'warn' ? 'warn' : 'error', str(body.msg, 300) ?? 'client_error', {
		source: 'client',
		user_id: uid,
		route: str(body.route, 200),
		status: typeof body.status === 'number' ? body.status : undefined,
		kind: str(body.kind, 50),
		detail: str(body.detail, 2000),
		stack: str(body.stack, 4000),
		ua: request.headers.get('user-agent')?.slice(0, 200)
	});
	return json({ ok: true });
}
