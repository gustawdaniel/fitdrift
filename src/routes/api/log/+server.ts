import { json } from '@sveltejs/kit';
import { log } from '../../../lib/server/log';

/** Przyjmuje błędy z przeglądarki (window.onerror, unhandledrejection, nieudane wywołania API). */
export async function POST({ request }) {
	let body: Record<string, unknown>;
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Nieprawidłowy JSON.' }, { status: 400 });
	}
	const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : undefined);
	log(body.level === 'warn' ? 'warn' : 'error', str(body.msg, 300) ?? 'client_error', {
		source: 'client',
		route: str(body.route, 200),
		status: typeof body.status === 'number' ? body.status : undefined,
		kind: str(body.kind, 50),
		detail: str(body.detail, 2000),
		stack: str(body.stack, 4000),
		ua: request.headers.get('user-agent')?.slice(0, 200)
	});
	return json({ ok: true });
}
