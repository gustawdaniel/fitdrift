import { redirect } from '@sveltejs/kit';
import { AuthError, createSession, finishGoogleLogin, oauthPurpose, publicOrigin } from '../../../../lib/server/auth';
import { finishGoogleFitConnect, syncGoogleFitWeights } from '../../../../lib/server/googleFit';
import { log } from '../../../../lib/server/log';

export async function GET({ url, request, cookies, locals }) {
	const origin = publicOrigin(url, request.headers);

	if (oauthPurpose(cookies) === 'fit') {
		if (!locals.user) redirect(303, '/login?next=%2Fsettings');
		let target: string;
		try {
			await finishGoogleFitConnect(cookies, origin, url.searchParams, locals.user.id);
			try {
				const s = await syncGoogleFitWeights(locals.user.id, 90);
				target = `/settings?fit=connected&weights=${s.weights}&days=${s.days}&sessions=${s.sessions}`;
			} catch {
				// połączenie zapisane, błąd pierwszego pobrania jest już w last_error
				target = '/settings?fit=connected';
			}
		} catch (err) {
			if (!(err instanceof AuthError)) log('error', 'google_fit_connect_failed', { source: 'google_fit', user_id: locals.user.id, error: err });
			const msg = err instanceof AuthError ? err.message : 'Nie udało się połączyć z Google Fit.';
			target = `/settings?fit_error=${encodeURIComponent(msg)}`;
		}
		redirect(303, target);
	}

	let target: string;
	try {
		const { user, returnTo } = await finishGoogleLogin(cookies, origin, url.searchParams);
		createSession(cookies, user.id);
		target = returnTo;
	} catch (err) {
		if (!(err instanceof AuthError)) log('error', 'login_failed', { source: 'auth', error: err });
		const msg = err instanceof AuthError ? err.message : 'Logowanie nie powiodło się.';
		target = `/login?error=${encodeURIComponent(msg)}`;
	}
	redirect(303, target);
}
