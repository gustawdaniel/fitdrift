import { redirect } from '@sveltejs/kit';
import { googleAuthUrl, publicOrigin } from '../../../lib/server/auth';
import { log } from '../../../lib/server/log';

export function GET({ url, request, cookies }) {
	const next = url.searchParams.get('next') ?? '/';
	let target: string;
	try {
		target = googleAuthUrl(cookies, publicOrigin(url, request.headers), next);
	} catch (err) {
		log('error', 'login_config', { source: 'auth', error: err });
		redirect(303, `/login?error=${encodeURIComponent('Logowanie Google nie jest skonfigurowane.')}`);
	}
	// redirect() z SvelteKit nie pozwala na adresy zewnętrzne — zwykła odpowiedź 303
	return new Response(null, { status: 303, headers: { location: target } });
}
