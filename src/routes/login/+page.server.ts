import { redirect } from '@sveltejs/kit';

export function load({ locals, url }) {
	if (locals.user) redirect(303, '/');
	return { error: url.searchParams.get('error'), next: url.searchParams.get('next') };
}
