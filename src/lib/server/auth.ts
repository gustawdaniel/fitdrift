import { createHash, randomBytes } from 'node:crypto';
import type { Cookies } from '@sveltejs/kit';
import { env } from './env';
import { claimLegacyData, db } from './db';
import { log } from './log';
import { notifyNewUser } from './notify';

export interface User {
	id: number;
	email: string;
	name: string | null;
	picture: string | null;
}

export const SESSION_COOKIE = 'fd_session';
const SESSION_DAYS = 30;
const DAY = 86_400_000;

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const token = () => randomBytes(32).toString('base64url');

/** Dane administratora do polityki prywatności i regulaminu. */
export const operator = () => ({
	name: env.OPERATOR_NAME || '[nazwa administratora]',
	email: env.CONTACT_EMAIL || '[adres kontaktowy]'
});

/** Czy użytkownik jest właścicielem instancji (dostęp do /errors, przejęcie danych sprzed kont). */
export function isOwner(user: User | null): boolean {
	const owner = env.OWNER_EMAIL?.trim().toLowerCase();
	return !!owner && user?.email.toLowerCase() === owner;
}

/** ALLOWED_EMAILS (po przecinku) zawęża rejestrację; puste = każdy z kontem Google. */
function allowed(email: string): boolean {
	const list = (env.ALLOWED_EMAILS ?? '')
		.split(',')
		.map((e: string) => e.trim().toLowerCase())
		.filter(Boolean);
	return list.length === 0 || list.includes(email.toLowerCase()) || email.toLowerCase() === env.OWNER_EMAIL?.trim().toLowerCase();
}

// ---- sesje: w bazie tylko hash tokenu, token w ciasteczku httpOnly ----

export function createSession(cookies: Cookies, userId: number): void {
	const t = token();
	const expires = Date.now() + SESSION_DAYS * DAY;
	db().prepare('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)').run(sha256(t), userId, expires);
	cookies.set(SESSION_COOKIE, t, { path: '/', httpOnly: true, sameSite: 'lax', expires: new Date(expires) });
}

/** Użytkownik z ciasteczka sesji; sesję po połowie ważności przedłuża (sliding). */
export function sessionUser(cookies: Cookies): User | null {
	const t = cookies.get(SESSION_COOKIE);
	if (!t) return null;
	const id = sha256(t);
	const row = db()
		.prepare(
			`SELECT s.expires_at, u.id, u.email, u.name, u.picture
       FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?`
		)
		.get(id) as (User & { expires_at: number }) | undefined;
	if (!row || row.expires_at < Date.now()) {
		if (row) db().prepare('DELETE FROM sessions WHERE id = ?').run(id);
		cookies.delete(SESSION_COOKIE, { path: '/' });
		return null;
	}
	if (row.expires_at - Date.now() < (SESSION_DAYS / 2) * DAY) {
		const expires = Date.now() + SESSION_DAYS * DAY;
		db().prepare('UPDATE sessions SET expires_at = ? WHERE id = ?').run(expires, id);
		cookies.set(SESSION_COOKIE, t, { path: '/', httpOnly: true, sameSite: 'lax', expires: new Date(expires) });
	}
	const { expires_at: _, ...user } = row;
	return user;
}

export function destroySession(cookies: Cookies): void {
	const t = cookies.get(SESSION_COOKIE);
	if (t) db().prepare('DELETE FROM sessions WHERE id = ?').run(sha256(t));
	cookies.delete(SESSION_COOKIE, { path: '/' });
	db().prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
}

// ---- Google OAuth 2.0 / OpenID Connect (authorization code + PKCE) ----

export const STATE_COOKIE = 'fd_oauth';

/** Odczytuje cel trwającego przepływu OAuth ('login' | 'fit') bez usuwania ciasteczka. */
export function oauthPurpose(cookies: Cookies): 'login' | 'fit' {
	try {
		const raw = JSON.parse(cookies.get(STATE_COOKIE) ?? '') as { purpose?: string };
		return raw.purpose === 'fit' ? 'fit' : 'login';
	} catch {
		return 'login';
	}
}

/**
 * Publiczny adres aplikacji. Produkcja: ORIGIN (adapter-node). Dev: z nagłówków proxy
 * (Tailscale serve podaje X-Forwarded-Proto), żeby działały i localhost, i *.ts.net.
 */
export function publicOrigin(url: URL, headers: Headers): string {
	if (env.ORIGIN) return env.ORIGIN.replace(/\/$/, '');
	const proto = headers.get('x-forwarded-proto') ?? url.protocol.replace(':', '');
	const host = headers.get('x-forwarded-host') ?? headers.get('host') ?? url.host;
	return `${proto}://${host}`;
}

export const redirectUri = (origin: string) => `${origin}/auth/google/callback`;

export function googleOAuthConfig() {
	const id = env.GOOGLE_CLIENT_ID;
	const secret = env.GOOGLE_CLIENT_SECRET;
	if (!id || !secret) throw new Error('Brak GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET w .env');
	return { id, secret };
}
const config = googleOAuthConfig;

/** Tylko bezpieczna lokalna ścieżka bez `//`, `/\` ani znaków sterujących. */
function safeReturnTo(v: unknown): string {
	return typeof v === 'string' && /^\/(?!\/|\\)/.test(v) && !/[\r\n\0]/.test(v) ? v : '/';
}

/** Adres ekranu zgody Google; state i code_verifier w krótkim ciasteczku. */
export function googleAuthUrl(cookies: Cookies, origin: string, returnTo: string): string {
	const { id } = config();
	const state = token();
	const verifier = token();
	const challenge = createHash('sha256').update(verifier).digest('base64url');
	cookies.set(STATE_COOKIE, JSON.stringify({ state, verifier, returnTo: safeReturnTo(returnTo) }), {
		path: '/auth',
		httpOnly: true,
		sameSite: 'lax',
		maxAge: 600
	});
	const q = new URLSearchParams({
		client_id: id,
		redirect_uri: redirectUri(origin),
		response_type: 'code',
		scope: 'openid email profile',
		state,
		code_challenge: challenge,
		code_challenge_method: 'S256',
		prompt: 'select_account'
	});
	return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

export class AuthError extends Error {}

/** Wymienia code na id_token, zakłada/aktualizuje użytkownika. Zwraca go razem z returnTo. */
export async function finishGoogleLogin(
	cookies: Cookies,
	origin: string,
	params: URLSearchParams
): Promise<{ user: User; returnTo: string }> {
	const raw = cookies.get(STATE_COOKIE);
	cookies.delete(STATE_COOKIE, { path: '/auth' });
	if (params.get('error')) throw new AuthError(`Google: ${params.get('error')}`);
	let saved: { state: string; verifier: string; returnTo: string };
	try {
		saved = JSON.parse(raw ?? '');
	} catch {
		throw new AuthError('Sesja logowania wygasła — spróbuj ponownie.');
	}
	const code = params.get('code');
	if (!code || params.get('state') !== saved.state) throw new AuthError('Nieprawidłowy stan logowania.');

	const { id, secret } = config();
	const res = await fetch('https://oauth2.googleapis.com/token', {
		method: 'POST',
		headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams({
			code,
			client_id: id,
			client_secret: secret,
			redirect_uri: redirectUri(origin),
			grant_type: 'authorization_code',
			code_verifier: saved.verifier
		}),
		signal: AbortSignal.timeout(15_000)
	});
	const tok = (await res.json()) as { id_token?: string; error?: string; error_description?: string };
	if (!res.ok || !tok.id_token) {
		log('warn', 'google_token_failed', { source: 'auth', status: res.status, error: tok.error, detail: tok.error_description });
		throw new AuthError('Google odrzucił logowanie.');
	}

	// id_token przyszedł bezpośrednio z endpointu tokenów Google po TLS — OIDC Core 3.1.3.7
	// pozwala wtedy pominąć weryfikację podpisu; sprawdzamy iss, aud i exp.
	const claims = JSON.parse(Buffer.from(tok.id_token.split('.')[1], 'base64url').toString()) as {
		iss: string;
		aud: string;
		exp: number;
		sub: string;
		email?: string;
		email_verified?: boolean;
		name?: string;
		picture?: string;
	};
	if (!['https://accounts.google.com', 'accounts.google.com'].includes(claims.iss) || claims.aud !== id || claims.exp * 1000 < Date.now()) {
		throw new AuthError('Nieprawidłowy token Google.');
	}
	if (!claims.email || !claims.email_verified) throw new AuthError('Konto Google bez potwierdzonego adresu e-mail.');
	if (!allowed(claims.email)) {
		log('warn', 'login_not_allowed', { source: 'auth', email: claims.email });
		throw new AuthError('To konto nie ma dostępu do aplikacji.');
	}

	const now = new Date().toISOString();
	const d = db();
	const isNew = !d.prepare('SELECT 1 FROM users WHERE google_sub = ?').get(claims.sub);
	d.prepare(
		`INSERT INTO users (google_sub, email, name, picture, created_at, last_login_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(google_sub) DO UPDATE SET email = excluded.email, name = excluded.name,
       picture = excluded.picture, last_login_at = excluded.last_login_at`
	).run(claims.sub, claims.email, claims.name ?? null, claims.picture ?? null, now, now);
	const user = d.prepare('SELECT id, email, name, picture FROM users WHERE google_sub = ?').get(claims.sub) as unknown as User;

	if (isOwner(user)) {
		const n = claimLegacyData(user.id);
		if (n) log('info', 'legacy_data_claimed', { source: 'auth', user_id: user.id, rows: n });
	}
	log('info', 'login', { source: 'auth', user_id: user.id });
	if (isNew) {
		const { n } = d.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number };
		log('info', 'user_registered', { source: 'auth', user_id: user.id });
		notifyNewUser(user, n);
	}

	return { user, returnTo: safeReturnTo(saved.returnTo) };
}
