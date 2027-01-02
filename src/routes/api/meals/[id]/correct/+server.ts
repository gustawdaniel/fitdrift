import { json } from '@sveltejs/kit';
import { MealPatchError, toMeal } from '../../../../../lib/meal';
import { QuotaError, refundAiQuota, takeAiQuota } from '../../../../../lib/server/aiQuota';
import { NoCorrectionError, proposeCorrection } from '../../../../../lib/server/corrections';
import { once, remembered, requestKey } from '../../../../../lib/server/idempotency';
import { log } from '../../../../../lib/server/log';
import { answer, body, mealId } from '../../../../../lib/server/mealHttp';
import { sniffMime } from '../../../../../lib/server/media';
import { getEntry, patchMeal, type PatchResult } from '../../../../../lib/server/meals';
import { listPreferences } from '../../../../../lib/server/preferences';

const MAX_AUDIO_BASE64 = 4 * 1024 * 1024;

/** { text } albo { audio } (WAV, base64): poprawka słowami. Model wybiera operacje, resztę liczy serwer. */
export async function POST({ params, request, locals }) {
	const uid = locals.user!.id;
	try {
		return await answer(uid, Number(params.id), async () => {
			const id = mealId(params);
			const key = requestKey(request);
			const before = remembered<PatchResult>(uid, key);
			if (before) return before;
			const b = await body(request);
			const text = typeof b.text === 'string' ? b.text.trim().slice(0, 1000) : '';
			const data = typeof b.audio === 'string' ? b.audio : null;
			if (data && (data.length > MAX_AUDIO_BASE64 || sniffMime(data) !== 'audio/wav')) throw new MealPatchError('Nieprawidłowe nagranie.');
			if (!data && text.length < 2) throw new MealPatchError('Napisz, co poprawić.');
			const entry = getEntry(uid, id);
			takeAiQuota(uid);
			let ops;
			try {
				ops = await proposeCorrection(toMeal(entry), listPreferences(uid), text, data ? { data, mimeType: 'audio/wav' } : undefined);
			} catch (err) {
				if (!(err instanceof NoCorrectionError)) refundAiQuota(uid);
				throw err;
			}
			// wpis mógł się zmienić, zanim model odpowiedział — wtedy konflikt zamiast nadpisania
			return once(uid, key, () => patchMeal(uid, id, ops, { tag: entry.tag, actor: 'ai' }));
		});
	} catch (err) {
		if (err instanceof QuotaError) return json({ error: err.message, code: 'quota' }, { status: 429 });
		log('error', 'correct_failed', { source: 'correct', user_id: uid, error: err });
		return json({ error: err instanceof Error ? err.message : 'Błąd poprawki', code: 'ai_unavailable' }, { status: 503 });
	}
}
