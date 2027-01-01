import { json, redirect } from '@sveltejs/kit';
import type { Handle, HandleServerError } from '@sveltejs/kit/hooks';
import { sessionUser } from './lib/server/auth';
import { getSettings } from './lib/server/db';
import { env } from './lib/server/env';
import { log } from './lib/server/log';
import { startMealQueue } from './lib/server/mealQueue';
import { startGoogleFitSync } from './lib/server/googleFit';

// posiłki „w tle” (auto-akcept ze zdjęcia) i opcjonalna synchronizacja wagi z Google Fit
startMealQueue();
startGoogleFitSync();

/** Strony i API dostępne bez logowania. */
// /mcp ma własną autoryzację (token Bearer z Ustawień)
const PUBLIC = ['/login', '/auth/', '/privacy', '/terms', '/mcp'];
const isPublic = (path: string) => PUBLIC.some((p) => (p.endsWith('/') ? path.startsWith(p) : path === p));

const CSP = [
	"default-src 'self'",
	"script-src 'self' 'unsafe-inline'",
	"style-src 'self' 'unsafe-inline'",
	"img-src 'self' data: blob: https://*.googleusercontent.com",
	"media-src 'self' blob:",
	"connect-src 'self'",
	"font-src 'self' data:",
	"object-src 'none'",
	"base-uri 'self'",
	"form-action 'self'",
	"frame-ancestors 'none'"
].join('; ');

function applySecurityHeaders(response: Response, https: boolean): void {
	response.headers.set('X-Content-Type-Options', 'nosniff');
	response.headers.set('X-Frame-Options', 'DENY');
	response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
	response.headers.set('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');
	response.headers.set('Content-Security-Policy', CSP);
	if (https) {
		response.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
	}
}

/**
 * Sesja → event.locals.user; bez sesji strony przekierowują na /login, API zwraca 401.
 * Do tego log każdego zapytania API: metoda, ścieżka, status, czas. 4xx → warn, 5xx → error.
 */
export const handle: Handle = async ({ event, resolve }) => {
	const start = performance.now();
	event.locals.user = sessionUser(event.cookies);
	const path = event.url.pathname;
	const https = Boolean(env.ORIGIN?.startsWith('https://') || event.url.protocol === 'https:');
	if (!event.locals.user && !isPublic(path)) {
		if (path.startsWith('/api/')) {
			const res = json({ error: 'Zaloguj się.' }, { status: 401 });
			applySecurityHeaders(res, https);
			return res;
		}
		const back = path + event.url.search;
		redirect(303, back === '/' ? '/login' : `/login?next=${encodeURIComponent(back)}`);
	}
	// motyw w <html data-theme> już przy renderze serwerowym — bez mignięcia domyślnych kolorów
	const theme = event.locals.user ? getSettings(event.locals.user.id).theme : 'default';
	const response = await resolve(event, { transformPageChunk: ({ html }) => html.replace('%fd.theme%', theme) });
	applySecurityHeaders(response, https);
	if ((path.startsWith('/api/') && path !== '/api/log') || path === '/mcp') {
		const ms = Math.round(performance.now() - start);
		const status = response.status;
		const fields = { source: 'http', route: path, method: event.request.method, status, ms, user_id: event.locals.user?.id };
		if (status >= 500) log('error', 'http_error', fields);
		else if (status >= 400) log('warn', 'http_client_error', fields);
		else log('info', 'http', fields);
	}
	return response;
};

/** Nieobsłużone wyjątki po stronie serwera (404 z frameworka idzie jako warn). */
export const handleError: HandleServerError = ({ kind, error, event }) => {
	// error(404) rzucony w load też tu trafia — ma własny status
	const own = (error as { status?: unknown })?.status;
	const status = kind === 'framework' || kind === 'validation' ? error.status : typeof own === 'number' ? own : 500;
	log(status >= 500 ? 'error' : 'warn', `unhandled_${kind}`, {
		source: 'server',
		route: event.url.pathname,
		status,
		error
	});
	return { message: status >= 500 ? 'Błąd serwera — spróbuj ponownie za chwilę.' : 'Nie znaleziono' };
};
