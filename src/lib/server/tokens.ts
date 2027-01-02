import { createHash, randomBytes } from 'node:crypto';
import type { User } from './auth';
import { db } from './db';

/**
 * 'full' — wszystkie narzędzia MCP, 'read' — tylko odczyt dziennika (bez zapisu i bez analiz AI),
 * 'goals' — jak 'read', a do tego ustawianie celów (set_goals).
 */
export type TokenScope = 'full' | 'read' | 'goals';
export const isTokenScope = (v: unknown): v is TokenScope => v === 'full' || v === 'read' || v === 'goals';

/** Osobiste tokeny API dla agentów AI (MCP). Pełny token widać tylko raz, przy tworzeniu. */
export interface ApiToken {
	id: number;
	name: string;
	prefix: string;
	scope: TokenScope;
	created_at: string;
	last_used_at: string | null;
}

/** Użytkownik rozpoznany po tokenie wraz z zakresem tego tokenu. */
export interface TokenUser extends User {
	scope: TokenScope;
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const MAX_TOKENS = 20;

export function listTokens(userId: number): ApiToken[] {
	return db()
		.prepare('SELECT id, name, prefix, scope, created_at, last_used_at FROM api_tokens WHERE user_id = ? ORDER BY id DESC')
		.all(userId) as unknown as ApiToken[];
}

export function createToken(userId: number, name: string, scope: TokenScope = 'full'): { token: string; info: ApiToken } {
	const { n } = db().prepare('SELECT COUNT(*) AS n FROM api_tokens WHERE user_id = ?').get(userId) as { n: number };
	if (n >= MAX_TOKENS) throw new Error(`Limit ${MAX_TOKENS} tokenów — usuń nieużywane.`);
	const token = `fd_${randomBytes(32).toString('base64url')}`;
	const prefix = token.slice(0, 7);
	const created_at = new Date().toISOString();
	const info = db()
		.prepare('INSERT INTO api_tokens (user_id, name, token_hash, prefix, scope, created_at) VALUES (?, ?, ?, ?, ?, ?)')
		.run(userId, name, sha256(token), prefix, scope, created_at);
	return { token, info: { id: Number(info.lastInsertRowid), name, prefix, scope, created_at, last_used_at: null } };
}

export function revokeToken(userId: number, id: number): boolean {
	return db().prepare('DELETE FROM api_tokens WHERE id = ? AND user_id = ?').run(id, userId).changes > 0;
}

/** Użytkownik z nagłówka `Authorization: Bearer fd_…`; odnotowuje ostatnie użycie. */
export function tokenUser(header: string | null): TokenUser | null {
	const m = header?.match(/^Bearer\s+(fd_[A-Za-z0-9_-]{20,})$/);
	if (!m) return null;
	const hash = sha256(m[1]);
	const user = db()
		.prepare(
			`SELECT u.id, u.email, u.name, u.picture, t.scope FROM api_tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash = ?`
		)
		.get(hash) as TokenUser | undefined;
	if (user) db().prepare('UPDATE api_tokens SET last_used_at = ? WHERE token_hash = ?').run(new Date().toISOString(), hash);
	return user ?? null;
}
