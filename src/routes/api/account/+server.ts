import { json } from '@sveltejs/kit';
import { SESSION_COOKIE } from '../../../lib/server/auth';
import { deleteUserData, userPhotoKeys } from '../../../lib/server/db';
import { deletePhotos } from '../../../lib/server/s3';
import { log } from '../../../lib/server/log';

/** Usunięcie konta ze wszystkimi danymi (wpisy, zdjęcia na S3, waga, ustawienia, sesje, tokeny). */
export async function DELETE({ locals, cookies }) {
	const id = locals.user!.id;
	// najpierw zdjęcia z S3 (po usunięciu wpisów nie byłoby skąd wziąć kluczy)
	const photos = userPhotoKeys(id);
	try {
		await deletePhotos(photos);
	} catch (err) {
		log('error', 'account_photos_delete_failed', { source: 'auth', user_id: id, photos: photos.length, error: err });
	}
	deleteUserData(id);
	cookies.delete(SESSION_COOKIE, { path: '/' });
	log('info', 'account_deleted', { source: 'auth', user_id: id });
	return json({ ok: true });
}
