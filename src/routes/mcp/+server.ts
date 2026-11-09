import { json } from '@sveltejs/kit';
import { handleRpc } from '../../lib/server/mcp';
import { tokenUser } from '../../lib/server/tokens';

/** MCP Streamable HTTP (bezstanowy): JSON-RPC w POST, odpowiedź application/json. */
export async function POST({ request }) {
	const user = tokenUser(request.headers.get('authorization'));
	if (!user) {
		return json(
			{ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Brak lub nieprawidłowy token — wygeneruj go w FitDrift → Ustawienia → Agent AI.' } },
			{ status: 401, headers: { 'WWW-Authenticate': 'Bearer realm="fitdrift"' } }
		);
	}
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, { status: 400 });
	}
	if (Array.isArray(body)) {
		const out = (await Promise.all(body.map((m) => handleRpc(m, user)))).filter(Boolean);
		return out.length ? json(out) : new Response(null, { status: 202 });
	}
	const res = await handleRpc(body, user);
	return res ? json(res) : new Response(null, { status: 202 });
}

// bez strumienia SSE i bez sesji — tylko POST
const notAllowed = () => new Response(null, { status: 405, headers: { Allow: 'POST' } });
export const GET = notAllowed;
export const DELETE = notAllowed;
