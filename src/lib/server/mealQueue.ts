import { estimateFood, NoFoodError, withNutrients } from './gemini';
import { db, getSettings, insertFoodLog, claimPendingMeal, finishPendingMeal, failPendingMeal, requeueStale, prunePendingMeals } from './db';
import { uploadPhoto } from './s3';
import { needsReview } from './review';
import { withPreferences } from './preferences';
import { log } from './log';

/**
 * Kolejka posiłków „w tle” (auto-akcept ze zdjęcia).
 *
 * Użytkownik robi zdjęcie, klika auto-akcept i odkłada telefon — je. Serwer rozpoznaje posiłek
 * (3.8-flash: p50 ~35 s, p95 ~113 s), dolicza mikroskładniki drugim przebiegiem i zapisuje wpis.
 * Pozycje trzymamy w SQLite, więc restart procesu nie gubi pracy: 'processing' wraca do 'queued'.
 */

const TICK_MS = 2000;
/** Ile pozycji równolegle — model jest wolny, ale kolejka jest osobista, więc 1 wystarcza. */
const CONCURRENCY = 1;

let started = false;
let running = 0;

async function processOne(): Promise<boolean> {
	const job = claimPendingMeal();
	if (!job) return false;
	const startedAt = Date.now();
	try {
		const image = job.image_b64 && job.mime ? { data: job.image_b64, mimeType: job.mime } : undefined;
		const isPhoto = !!image && !image.mimeType.startsWith('audio/');
		let photoKey: string | null = null;
		if (image && isPhoto) {
			try {
				photoKey = await uploadPhoto(Buffer.from(image.data, 'base64'), image.mimeType, job.user_id);
			} catch (err) {
				log('warn', 's3_upload_failed', { source: 'queue', pending_id: job.id, error: err instanceof Error ? err.message : String(err) });
			}
		}
		const food = await withNutrients(withPreferences(job.user_id, await estimateFood(job.text ?? '', image)));
		// wpis i zamknięcie pozycji w jednej transakcji: restart pomiędzy nimi nie zapisze posiłku drugi raz
		const d = db();
		let id: number;
		d.exec('BEGIN IMMEDIATE');
		try {
			id = insertFoodLog(
				job.user_id,
				{
					name: food.name,
					meal: null,
					quantity: food.quantity,
					units: food.unit,
					calories: food.calories,
					protein: food.protein_g,
					fat: food.fat_g,
					carbs: food.carbs_g,
					meta: {
						source: isPhoto ? 'photo' : 'text',
						auto: true,
						items: food.items,
						note: food.note,
						confidence: food.confidence,
						photo_key: photoKey ?? undefined,
						review: needsReview(getSettings(job.user_id).review, food.confidence) || undefined
					},
					nutrients: food.nutrients,
					// pozycje sprzed kolumny eaten_time: jak dotąd, godzina zapisu
					eaten_time: job.eaten_time ?? undefined
				},
				job.date
			).id;
			finishPendingMeal(job.id, id);
			d.exec('COMMIT');
		} catch (err) {
			d.exec('ROLLBACK');
			throw err;
		}
		log('info', 'auto_meal_saved', {
			source: 'queue',
			pending_id: job.id,
			log_id: id,
			ms: Date.now() - startedAt,
			kcal: food.calories,
			items: food.items?.length
		});
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		failPendingMeal(job.id, job.attempts, message, err instanceof NoFoodError);
		log('error', 'auto_meal_failed', { source: 'queue', pending_id: job.id, attempt: job.attempts + 1, ms: Date.now() - startedAt, error: message });
	}
	return true;
}

async function tick() {
	if (running >= CONCURRENCY) return;
	running++;
	try {
		// drenuj kolejkę, dopóki są pozycje
		while (await processOne()) {
			/* next */
		}
	} catch (err) {
		log('error', 'queue_tick_failed', { source: 'queue', error: err instanceof Error ? err.message : String(err) });
	} finally {
		running--;
	}
}

/** Startuje worker raz na proces (wywoływane z hooks.server.ts). */
export function startMealQueue(): void {
	if (started) return;
	started = true;
	const requeued = requeueStale();
	if (requeued) log('warn', 'queue_requeued_after_restart', { source: 'queue', count: requeued });
	prunePendingMeals();
	setInterval(tick, TICK_MS).unref?.();
	// pierwsze sprawdzenie od razu, żeby nie czekać 2 s po starcie
	void tick();
	log('info', 'queue_started', { source: 'queue', tick_ms: TICK_MS });
}
