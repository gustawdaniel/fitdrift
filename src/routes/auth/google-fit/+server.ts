import { redirect } from '@sveltejs/kit';
import { publicOrigin } from '../../../lib/server/auth';
import { googleFitAuthUrl } from '../../../lib/server/googleFit';
import { log } from '../../../lib/server/log';

export function GET({ url, request, cookies, locals }) {
	if (!locals.user) redirect(303, '/login?next=%2Fsettings');
	let target: string;
	try {
		target = googleFitAuthUrl(cookies, publicOrigin(url, request.headers), locals.user.id, locals.user.email);
	} catch (err) {
		log('error', 'google_fit_config', { source: 'google_fit', error: err });
		redirect(303, `/settings?fit_error=${encodeURIComponent('Integracja Google nie jest skonfigurowana.')}`);
	}
	return new Response(null, { status: 303, headers: { location: target } });
}
