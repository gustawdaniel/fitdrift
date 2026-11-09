import { error } from '@sveltejs/kit';
import { isOwner } from '../../lib/server/auth';
import { recentErrors } from '../../lib/server/log';

// log błędów jest wspólny dla wszystkich kont — widzi go tylko właściciel instancji
export function load({ locals }) {
	if (!isOwner(locals.user)) error(404, 'Nie znaleziono');
	return { errors: recentErrors(200) };
}
