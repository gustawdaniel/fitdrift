import { json } from '@sveltejs/kit';
import { estimateFood, withNutrients, NoFoodError, type FoodImage } from '../../../../lib/server/gemini';
import { sniffMime } from '../../../../lib/server/media';
import { uploadPhoto } from '../../../../lib/server/s3';
import { log } from '../../../../lib/server/log';
import { countActivePendingMeals, enqueueMeal, isDate, localDate, localTime, pendingByClientKey } from '../../../../lib/server/db';
import { requestKey } from '../../../../lib/server/idempotency';
import { withPreferences } from '../../../../lib/server/preferences';
import { QuotaError, refundAiQuota, takeAiQuota } from '../../../../lib/server/aiQuota';

const MAX_IMAGE_BASE64 = 8 * 1024 * 1024;
const MAX_TEXT_LEN = 1000;
const MAX_ACTIVE_PENDING = 5;

export async function POST({ request, locals }) {
	let text: unknown;
	let image: unknown;
	let autoAccept = false;
	let date: unknown;
	let time: unknown;
	try {
		({ text, image, auto_accept: autoAccept, date, time } = await request.json());
	} catch (err) {
		log('warn', 'estimate_bad_json', { source: 'estimate', status: 400, length: request.headers.get('content-length'), error: err });
		return json({ error: 'Nieprawidłowy JSON.' }, { status: 400 });
	}

	let img: FoodImage | undefined;
	if (image != null) {
		const i = image as Partial<FoodImage>;
		const mime = typeof i.data === 'string' ? sniffMime(i.data) : null;
		if (typeof i.data !== 'string' || !mime) {
			log('warn', 'estimate_bad_image', {
				source: 'estimate',
				status: 400,
				mime: typeof i.mimeType === 'string' ? i.mimeType.slice(0, 40) : typeof i.mimeType,
				data_type: typeof i.data,
				data_head: typeof i.data === 'string' ? i.data.slice(0, 16) : undefined
			});
			return json({ error: 'Nieprawidłowe zdjęcie (dozwolone: JPEG, PNG, WebP, HEIC).' }, { status: 400 });
		}
		if (i.data.length > MAX_IMAGE_BASE64) {
			log('warn', 'estimate_image_too_large', { source: 'estimate', status: 413, image_kb: Math.round(i.data.length / 1024) });
			return json({ error: 'Zdjęcie jest za duże.' }, { status: 413 });
		}
		img = { data: i.data, mimeType: mime };
	}

	const t = typeof text === 'string' ? text.trim() : '';
	if (t.length > MAX_TEXT_LEN) {
		return json({ error: `Opis posiłku może mieć maksymalnie ${MAX_TEXT_LEN} znaków.` }, { status: 400 });
	}
	if (!img && t.length < 3) {
		log('warn', 'estimate_no_input', { source: 'estimate', status: 400, text_len: t.length, has_image: image != null });
		return json({ error: 'Podaj opis posiłku (min. 3 znaki) lub zdjęcie.' }, { status: 400 });
	}

	if (!locals.user) return json({ error: 'Zaloguj się.' }, { status: 401 });
	const uid = locals.user.id;
	// telefon ponawia wysłanie, gdy nie doczekał się odpowiedzi — ten sam klucz to ten sam posiłek
	const key = requestKey(request);
	const known = autoAccept === true && key ? pendingByClientKey(uid, key) : null;
	if (known != null) return json({ queued: true, pending_id: known }, { status: 202 });
	if (autoAccept === true && countActivePendingMeals(uid) >= MAX_ACTIVE_PENDING) {
		return json({ error: 'Masz już kilka posiłków w kolejce — poczekaj chwilę aż się przeliczą.' }, { status: 429 });
	}
	try {
		takeAiQuota(uid);
	} catch (err) {
		if (!(err instanceof QuotaError)) throw err;
		log('info', 'ai_quota_exceeded', { source: 'estimate', user_id: uid, status: 429 });
		return json({ error: err.message }, { status: 429 });
	}

	// Auto-akcept: przyjmujemy posiłek od razu i przetwarzamy w tle (patrz mealQueue.ts).
	// Użytkownik nie czeka ~40 s na 3.8-flash — dostaje 202 i wpis pojawi się sam.
	if (autoAccept === true) {
		const id = enqueueMeal(uid, {
			date: isDate(date) && date <= localDate() ? date : localDate(),
			text: t,
			image: img ?? null,
			eaten_time: typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time) ? time : !isDate(date) || date === localDate() ? localTime() : null,
			client_key: key
		});
		log('info', 'estimate_queued', { source: 'estimate', pending_id: id, has_image: !!img, text_len: t.length });
		return json({ queued: true, pending_id: id }, { status: 202 });
	}

	try {
		// Zdjęcie użytkownika trafia na S3 (tak jak te z importu Lose It).
		let photoKey: string | null = null;
		if (img && !img.mimeType.startsWith('audio/')) {
			try {
				photoKey = await uploadPhoto(Buffer.from(img.data, 'base64'), img.mimeType, uid);
			} catch (err) {
				log('warn', 's3_upload_failed', {
					source: 'estimate',
					error: err instanceof Error ? err.message : String(err)
				});
			}
		}
		const food = await withNutrients(withPreferences(uid, await estimateFood(t, img)));
		return json({ food, photo_key: photoKey });
	} catch (err) {
		if (!(err instanceof NoFoodError)) refundAiQuota(uid);
		// Nie 502: proxy (Cloudflare/Caddy) podmienia odpowiedzi 502 na stronę HTML.
		return json(
			{ error: err instanceof Error ? err.message : 'Błąd estymacji' },
			{ status: err instanceof NoFoodError ? 422 : 503 }
		);
	}
}
