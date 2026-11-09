import { isOwner, operator } from '../lib/server/auth';
import { getSettings } from '../lib/server/db';

export function load({ locals }) {
	return {
		user: locals.user,
		owner: isOwner(locals.user),
		operator: operator(),
		theme: locals.user ? getSettings(locals.user.id).theme : 'default'
	};
}
