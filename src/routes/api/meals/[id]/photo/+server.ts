import { json } from '@sveltejs/kit';
import { parseMeta } from '../../../../../lib/meal';
import { db } from '../../../../../lib/server/db';
import { log } from '../../../../../lib/server/log';
import { getPhoto, isPhotoKey } from '../../../../../lib/server/s3';

/** Prywatne zdjęcie posiłku — dostępne wyłącznie dla właściciela wpisu, na wyraźne żądanie z UI. */
export async function GET({ params, locals }) {
	const id = Number(params.id);
	if (!Number.isInteger(id) || id <= 0) return json({ error: 'Nieprawidłowe id.' }, { status: 400 });
	const uid = locals.user!.id;
	const row = db()
		.prepare('SELECT meta FROM food_logs WHERE id = ? AND user_id = ? AND deleted = 0')
		.get(id, uid) as { meta: string | null } | undefined;
	if (!row) return json({ error: 'Nie znaleziono wpisu.' }, { status: 404 });
	const key = parseMeta(row.meta).photo_key;
	if (typeof key !== 'string' || !isPhotoKey(key)) return json({ error: 'Ten wpis nie ma zdjęcia.' }, { status: 404 });
	try {
		const photo = await getPhoto(key);
		if (!photo) return json({ error: 'Zdjęcie jest niedostępne.' }, { status: 404 });
		return new Response(new Uint8Array(photo.body), {
			status: 200,
			headers: {
				'Content-Type': photo.contentType,
				'Cache-Control': 'private, max-age=86400',
				'X-Content-Type-Options': 'nosniff'
			}
		});
	} catch (err) {
		log('warn', 's3_get_failed', { source: 'photo', user_id: uid, meal_id: id, error: err instanceof Error ? err.message : String(err) });
		return json({ error: 'Nie udało się pobrać zdjęcia.' }, { status: 502 });
	}
}
