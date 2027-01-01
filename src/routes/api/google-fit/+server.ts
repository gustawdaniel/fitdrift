import { json } from '@sveltejs/kit';
import { disconnectGoogleFit, googleFitStatus, syncGoogleFitHistory, syncGoogleFitWeights } from '../../../lib/server/googleFit';

export function GET({ locals }) {
	return json({ status: googleFitStatus(locals.user!.id) });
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
	try {
		if (history) return json({ ok: true, history: await syncGoogleFitHistory(uid), status: googleFitStatus(uid) });
		const summary = await syncGoogleFitWeights(uid, days);
		return json({ ok: true, ...summary, status: googleFitStatus(uid) });
	} catch (err) {
		return json({ error: err instanceof Error ? err.message : 'Błąd synchronizacji Google Fit.', status: googleFitStatus(uid) }, { status: 400 });
	}
}

export async function DELETE({ locals }) {
	await disconnectGoogleFit(locals.user!.id);
	return json({ ok: true, status: googleFitStatus(locals.user!.id) });
}
