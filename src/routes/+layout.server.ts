import { isOwner, operator } from '../lib/server/auth';
import { getSettings } from '../lib/server/db';

export function load({ locals }) {
	const settings = locals.user ? getSettings(locals.user.id) : null;
	return {
		user: locals.user,
		owner: isOwner(locals.user),
		operator: operator(),
		theme: settings?.theme ?? 'default',
		lang: settings?.lang ?? 'pl'
	};
}
