import { json } from '@sveltejs/kit';
import { createToken, isTokenScope, listTokens, revokeToken } from '../../../lib/server/tokens';

export function GET({ locals }) {
	return json({ tokens: listTokens(locals.user!.id) });
}

export async function POST({ request, locals }) {
	let body: Record<string, unknown> = {};
	try {
		body = await request.json();
	} catch {
		// nazwa opcjonalna
	}
	const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 60) : 'Agent AI';
	const scope = body.scope ?? 'full';
	if (!isTokenScope(scope)) return json({ error: 'Nieprawidłowy zakres tokenu.' }, { status: 400 });
	try {
		return json(createToken(locals.user!.id, name, scope), { status: 201 });
	} catch (err) {
		return json({ error: err instanceof Error ? err.message : 'Błąd' }, { status: 400 });
	}
}

export function DELETE({ url, locals }) {
	const id = Number(url.searchParams.get('id'));
	if (!Number.isInteger(id) || !revokeToken(locals.user!.id, id)) return json({ error: 'Nie znaleziono tokenu.' }, { status: 404 });
	return json({ ok: true });
}
