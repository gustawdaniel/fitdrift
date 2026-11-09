import { redirect } from '@sveltejs/kit';
import { AuthError, createSession, finishGoogleLogin, publicOrigin } from '../../../../lib/server/auth';
import { log } from '../../../../lib/server/log';

export async function GET({ url, request, cookies }) {
	let target: string;
	try {
		const { user, returnTo } = await finishGoogleLogin(cookies, publicOrigin(url, request.headers), url.searchParams);
		createSession(cookies, user.id);
		target = returnTo;
	} catch (err) {
		if (!(err instanceof AuthError)) log('error', 'login_failed', { source: 'auth', error: err });
		const msg = err instanceof AuthError ? err.message : 'Logowanie nie powiodło się.';
		target = `/login?error=${encodeURIComponent(msg)}`;
	}
	redirect(303, target);
}
