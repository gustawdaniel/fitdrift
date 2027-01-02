import { json } from '@sveltejs/kit';
import { disconnectGoogleFit, googleFitJob, googleFitStatus, startGoogleFitJob } from '../../../lib/server/googleFit';

export function GET({ locals }) {
	return json({ status: googleFitJob(locals.user!.id) });
}

export async function POST({ request, locals }) {
	const uid = locals.user!.id;
	let days = 90;
	let history = false;
	try {
		const body = (await request.json()) as { days?: unknown; history?: unknown };
		history = body.history === true;
		if (typeof body.days === 'number' && Number.isFinite(body.days) && body.days >= 1 && body.days <= 3650) {
			days = Math.round(body.days);
		}
	} catch {
		// domyślne 90 dni
	}
	if (!googleFitJob(uid).connected) return json({ error: 'Google Fit nie jest połączone.' }, { status: 400 });
	const job = startGoogleFitJob(uid, history ? 'history' : 'sync', days);
	if (!job) return json({ error: 'Pobieranie z Google Fit już trwa. Poczekaj, aż się skończy.' }, { status: 409 });
	return json({ ok: true, job }, { status: 202 });
}

export async function DELETE({ locals }) {
	await disconnectGoogleFit(locals.user!.id);
	return json({ ok: true, status: googleFitStatus(locals.user!.id) });
}
