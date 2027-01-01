import { DatabaseSync } from 'node:sqlite';
import { NUTRIENT_KEYS, scaleNutrients, type Nutrients } from '../nutrients';
import type { MealItem } from '../meal';
import type { FoodItem } from '../types';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const DB_PATH = process.env.FITDRIFT_DB ?? resolve(here, '../../../data/fitdrift.db');

let _db: DatabaseSync | null = null;

/** Pojedyncze połączenie do SQLite. */
export function db(): DatabaseSync {
	if (!_db) {
		_db = new DatabaseSync(DB_PATH);
		_db.exec('PRAGMA busy_timeout = 5000;');
		// meta: JSON ze źródłem wpisu, składnikami z AI, porcją — szczegóły wpisu
		const cols = _db.prepare('PRAGMA table_info(food_logs)').all() as { name: string }[];
		if (cols.length && !cols.some((c) => c.name === 'meta')) _db.exec('ALTER TABLE food_logs ADD COLUMN meta TEXT');
		migrateUsers(_db);
		// godzina posiłku (HH:MM, Europe/Warsaw) — do histogramu makro wg pory dnia
		const cols2 = _db.prepare('PRAGMA table_info(food_logs)').all() as { name: string }[];
		if (!cols2.some((c) => c.name === 'eaten_time')) _db.exec('ALTER TABLE food_logs ADD COLUMN eaten_time TEXT');
		// składniki szczegółowe (sat_fat, sugars, fiber, sodium były już w imporcie z Lose It)
		for (const k of NUTRIENT_KEYS) {
			if (!cols2.some((c) => c.name === k)) _db.exec(`ALTER TABLE food_logs ADD COLUMN ${k} REAL`);
		}
		// USDA: składniki szczegółowe na 100 g jako JSON (wypełnia scripts/import-fdc-nutrients.mjs)
		const bf = _db.prepare('PRAGMA table_info(basic_foods)').all() as { name: string }[];
		if (bf.length && !bf.some((c) => c.name === 'nutrients')) _db.exec('ALTER TABLE basic_foods ADD COLUMN nutrients TEXT');
		// osobiste tokeny API (MCP) — w bazie tylko hash
		_db.exec(`CREATE TABLE IF NOT EXISTS api_tokens (			id INTEGER PRIMARY KEY AUTOINCREMENT,
			user_id INTEGER NOT NULL,
			name TEXT NOT NULL,
			token_hash TEXT NOT NULL UNIQUE,
			prefix TEXT NOT NULL,
			created_at TEXT NOT NULL,
			last_used_at TEXT
		)`);
		// dzienny licznik analiz AI na konto (aiQuota.ts)
		_db.exec(`CREATE TABLE IF NOT EXISTS ai_usage (
			user_id INTEGER NOT NULL, date TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 0,
			PRIMARY KEY (user_id, date)
		)`);
		// efemeryczny dzienny licznik po hashu google_sub (bez PII, czyszczony po północy) —
		// blokuje resetowanie limitu przez usunięcie i ponowne założenie konta
		_db.exec(`CREATE TABLE IF NOT EXISTS ai_subject_usage (
			subject_hash TEXT NOT NULL, date TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 0,
			PRIMARY KEY (subject_hash, date)
		)`);
		// posiłki przyjmowane „w tle” (auto-akcept ze zdjęcia): kolejka + stan przetwarzania
		_db.exec(`CREATE TABLE IF NOT EXISTS pending_meals (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			user_id INTEGER NOT NULL,
			date TEXT NOT NULL,
			text TEXT,
			image_b64 TEXT,
			mime TEXT,
			status TEXT NOT NULL DEFAULT 'queued',
			attempts INTEGER NOT NULL DEFAULT 0,
			log_id INTEGER,
			error TEXT,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		)`);
		// godzina zjedzenia (nie przetworzenia) i klucz z telefonu: ponowione wysłanie nie tworzy drugiego wpisu
		const pm = (_db.prepare('PRAGMA table_info(pending_meals)').all() as { name: string }[]).map((c) => c.name);
		for (const c of ['eaten_time', 'client_key', 'next_at']) if (!pm.includes(c)) _db.exec(`ALTER TABLE pending_meals ADD COLUMN ${c} TEXT`);
		_db.exec('CREATE UNIQUE INDEX IF NOT EXISTS pending_meals_client ON pending_meals (user_id, client_key) WHERE client_key IS NOT NULL');
		// kiedy wpis powstał — osobno od godziny zjedzenia
		if (!cols2.some((c) => c.name === 'logged_at')) _db.exec('ALTER TABLE food_logs ADD COLUMN logged_at TEXT');
		// historia zmian wpisu (cofanie), klucze powtórzeń i zapamiętane produkty — meals.ts, preferences.ts
		_db.exec(`CREATE TABLE IF NOT EXISTS meal_revisions (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			user_id INTEGER NOT NULL, log_id INTEGER NOT NULL,
			actor TEXT NOT NULL, ops TEXT NOT NULL,
			before TEXT NOT NULL, after_tag TEXT NOT NULL,
			undone INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
		)`);
		_db.exec('CREATE INDEX IF NOT EXISTS meal_revisions_log ON meal_revisions (log_id, id)');
		_db.exec(`CREATE TABLE IF NOT EXISTS idempotency_keys (
			user_id INTEGER NOT NULL, key TEXT NOT NULL, response TEXT NOT NULL, created_at TEXT NOT NULL,
			PRIMARY KEY (user_id, key)
		)`);
		_db.exec(`CREATE TABLE IF NOT EXISTS food_preferences (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			user_id INTEGER NOT NULL, key TEXT NOT NULL, phrase TEXT NOT NULL, product TEXT NOT NULL,
			uses INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
			UNIQUE (user_id, key)
		)`);
		_db.exec('CREATE INDEX IF NOT EXISTS pending_meals_status ON pending_meals (status, id)');
		_db.exec('CREATE INDEX IF NOT EXISTS pending_meals_user ON pending_meals (user_id, id DESC)');
	}
	return _db;
}

export interface PendingMeal {
	id: number;
	user_id: number;
	date: string;
	text: string | null;
	image_b64: string | null;
	mime: string | null;
	status: 'queued' | 'processing' | 'done' | 'error';
	attempts: number;
	log_id: number | null;
	error: string | null;
	created_at: string;
	updated_at: string;
	eaten_time: string | null;
	client_key: string | null;
	next_at: string | null;
}

/** Pozycja przyjęta wcześniej z tym samym kluczem z telefonu. */
export function pendingByClientKey(userId: number, key: string): number | null {
	const row = db().prepare('SELECT id FROM pending_meals WHERE user_id = ? AND client_key = ?').get(userId, key) as { id: number } | undefined;
	return row?.id ?? null;
}

export function enqueueMeal(
	userId: number,
	e: { date: string; text: string; image: { data: string; mimeType: string } | null; eaten_time?: string | null; client_key?: string | null }
): number {
	const now = new Date().toISOString();
	const info = db()
		.prepare(
			`INSERT INTO pending_meals (user_id, date, text, image_b64, mime, status, attempts, created_at, updated_at, eaten_time, client_key)
       VALUES (?, ?, ?, ?, ?, 'queued', 0, ?, ?, ?, ?)`
		)
		.run(userId, e.date, e.text, e.image?.data ?? null, e.image?.mimeType ?? null, now, now, e.eaten_time ?? null, e.client_key ?? null);
	return Number(info.lastInsertRowid);
}

/** Liczba aktywnych (oczekujących lub przetwarzanych) pozycji w kolejce użytkownika. */
export function countActivePendingMeals(userId: number): number {
	const row = db()
		.prepare(`SELECT COUNT(*) AS n FROM pending_meals WHERE user_id = ? AND status IN ('queued', 'processing')`)
		.get(userId) as { n: number };
	return Number(row.n);
}

/** Ostatnie pozycje kolejki (bez base64 — zdjęcie może mieć megabajt). */
export function pendingMeals(userId: number, limit = 10) {
	return db()
		.prepare(
			`SELECT id, status, attempts, log_id, error, created_at, updated_at, date, eaten_time, client_key, mime,
              substr(COALESCE(text, ''), 1, 80) AS text
       FROM pending_meals WHERE user_id = ?
       ORDER BY id DESC LIMIT ?`
		)
		.all(userId, limit) as unknown as Array<
		Pick<PendingMeal, 'id' | 'status' | 'attempts' | 'log_id' | 'error' | 'created_at' | 'updated_at' | 'date' | 'eaten_time' | 'client_key' | 'mime'> & {
			text: string;
		}
	>;
}

/** Rezerwuje najstarszą pozycję kolejki do przetworzenia (atomowo). */
export function claimPendingMeal(): PendingMeal | null {
	const d = db();
	d.exec('BEGIN IMMEDIATE');
	try {
		const row = d
			.prepare(`SELECT * FROM pending_meals WHERE status = 'queued' AND (next_at IS NULL OR next_at <= ?) ORDER BY id ASC LIMIT 1`)
			.get(new Date().toISOString()) as
			| unknown
			| undefined;
		const claimed = row as PendingMeal | undefined;
		if (!claimed) {
			d.exec('COMMIT');
			return null;
		}
		d.prepare(`UPDATE pending_meals SET status = 'processing', updated_at = ? WHERE id = ?`).run(
			new Date().toISOString(),
			claimed.id
		);
		d.exec('COMMIT');
		return { ...claimed, status: 'processing' };
	} catch (err) {
		d.exec('ROLLBACK');
		throw err;
	}
}

export function finishPendingMeal(id: number, logId: number): void {
	db()
		.prepare(
			`UPDATE pending_meals SET status = 'done', log_id = ?, image_b64 = NULL, error = NULL, updated_at = ? WHERE id = ?`
		)
		.run(logId, new Date().toISOString(), id);
}

/** Przerwy przed kolejnymi próbami; po ostatniej pozycja zostaje jako 'error' i można ją ponowić ręcznie. */
const RETRY_DELAYS_S = [5, 60, 300, 1800];

/** Błąd przejściowy wraca do kolejki z coraz dłuższą przerwą; `final` (np. brak jedzenia na zdjęciu) — od razu 'error'. */
export function failPendingMeal(id: number, attempts: number, message: string, final = false): void {
	const wait = final ? undefined : RETRY_DELAYS_S[attempts];
	const now = Date.now();
	db()
		.prepare(`UPDATE pending_meals SET status = ?, attempts = ?, error = ?, updated_at = ?, next_at = ? WHERE id = ?`)
		.run(
			wait == null ? 'error' : 'queued',
			attempts + 1,
			message.slice(0, 500),
			new Date(now).toISOString(),
			wait == null ? null : new Date(now + wait * 1000).toISOString(),
			id
		);
}

/** Ponawia pozycję z błędem, opcjonalnie z dopisanym opisem. */
export function retryPendingMeal(userId: number, id: number, text?: string): boolean {
	return (
		db()
			.prepare(
				`UPDATE pending_meals SET status = 'queued', attempts = 0, next_at = NULL, error = NULL, text = COALESCE(?, text), updated_at = ?
         WHERE id = ? AND user_id = ? AND status = 'error'`
			)
			.run(text ?? null, new Date().toISOString(), id, userId).changes > 0
	);
}

export function pendingMealById(id: number): PendingMeal | null {
	return (db().prepare('SELECT * FROM pending_meals WHERE id = ?').get(id) as unknown as PendingMeal) ?? null;
}

export function cancelPendingMeal(userId: number, id: number): boolean {
	const info = db()
		.prepare(`DELETE FROM pending_meals WHERE id = ? AND user_id = ? AND status IN ('queued', 'error')`)
		.run(id, userId);
	return Number(info.changes) > 0;
}

/** Po restarcie kontenera pozycje 'processing' wracają do kolejki. */
export function requeueStale(): number {
	const info = db()
		.prepare(`UPDATE pending_meals SET status = 'queued', updated_at = ? WHERE status = 'processing'`)
		.run(new Date().toISOString());
	return Number(info.changes);
}

export function prunePendingMeals(days = 7): void {
	const cut = new Date(Date.now() - days * 86_400_000).toISOString();
	db().prepare(`DELETE FROM pending_meals WHERE status IN ('done', 'error') AND updated_at < ?`).run(cut);
	db().prepare('DELETE FROM idempotency_keys WHERE created_at < ?').run(new Date(Date.now() - 30 * 86_400_000).toISOString());
}

/**
 * v1: konta użytkowników. Dane sprzed migracji dostają user_id = 0 („nieprzypisane”)
 * i przechodzą na konto z OWNER_EMAIL przy jego pierwszym logowaniu (claimLegacyData).
 */
function migrateUsers(d: DatabaseSync) {
	const { user_version } = d.prepare('PRAGMA user_version').get() as { user_version: number };
	if (user_version >= 1) return;
	d.exec(`
		BEGIN;
		CREATE TABLE IF NOT EXISTS users (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			google_sub TEXT NOT NULL UNIQUE,
			email TEXT NOT NULL,
			name TEXT,
			picture TEXT,
			created_at TEXT NOT NULL,
			last_login_at TEXT
		);
		CREATE TABLE IF NOT EXISTS sessions (
			id TEXT PRIMARY KEY,
			user_id INTEGER NOT NULL,
			expires_at INTEGER NOT NULL
		);
		CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

		CREATE TABLE IF NOT EXISTS food_logs (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			date TEXT, name TEXT, icon TEXT, meal TEXT,
			quantity REAL, units TEXT, calories REAL, deleted INTEGER,
			fat REAL, protein REAL, carbs REAL, sat_fat REAL, sugars REAL,
			fiber REAL, cholesterol REAL, sodium REAL, meta TEXT
		);
		ALTER TABLE food_logs ADD COLUMN user_id INTEGER NOT NULL DEFAULT 0;
		CREATE INDEX IF NOT EXISTS idx_food_logs_user_date ON food_logs(user_id, date);

		CREATE TABLE IF NOT EXISTS weights (date TEXT PRIMARY KEY, weight REAL, updated_at TEXT, deleted INTEGER);
		CREATE TABLE weights_v1 (
			user_id INTEGER NOT NULL DEFAULT 0, date TEXT NOT NULL, weight REAL, updated_at TEXT, deleted INTEGER,
			PRIMARY KEY (user_id, date)
		);
		INSERT INTO weights_v1 (user_id, date, weight, updated_at, deleted) SELECT 0, date, weight, updated_at, deleted FROM weights;
		DROP TABLE weights;
		ALTER TABLE weights_v1 RENAME TO weights;

		CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
		CREATE TABLE settings_v1 (
			user_id INTEGER NOT NULL DEFAULT 0, key TEXT NOT NULL, value TEXT,
			PRIMARY KEY (user_id, key)
		);
		INSERT INTO settings_v1 (user_id, key, value) SELECT 0, key, value FROM settings;
		DROP TABLE settings;
		ALTER TABLE settings_v1 RENAME TO settings;

		PRAGMA user_version = 1;
		COMMIT;
	`);
}

/** Przenosi dane sprzed kont (user_id = 0) na wskazanego użytkownika. */
export function claimLegacyData(userId: number): number {
	const d = db();
	let n = 0;
	for (const t of ['food_logs', 'weights', 'settings']) {
		n += Number(d.prepare(`UPDATE ${t} SET user_id = ? WHERE user_id = 0`).run(userId).changes);
	}
	return n;
}

/** Klucze zdjęć posiłków użytkownika na S3 (z meta wpisów, także usuniętych). */
export function userPhotoKeys(userId: number): string[] {
	return (
		db()
			.prepare(
				`SELECT json_extract(meta, '$.photo_key') AS k FROM food_logs
         WHERE user_id = ? AND json_valid(meta) AND json_extract(meta, '$.photo_key') IS NOT NULL`
			)
			.all(userId) as { k: string }[]
	).map((r) => r.k);
}

/** Usuwa konto i wszystkie dane użytkownika (RODO: prawo do usunięcia). */
export function deleteUserData(userId: number): void {
	const d = db();
	d.exec('BEGIN');
	try {
		for (const t of ['food_logs', 'weights', 'settings', 'sessions', 'api_tokens', 'ai_usage', 'pending_meals', 'meal_revisions', 'idempotency_keys', 'food_preferences']) {
			d.prepare(`DELETE FROM ${t} WHERE user_id = ?`).run(userId);
		}
		d.prepare('DELETE FROM users WHERE id = ?').run(userId);
		d.exec('COMMIT');
	} catch (e) {
		d.exec('ROLLBACK');
		throw e;
	}
}

export interface WeightPoint {
	date: string;
	weight: number | null;
}

export function weightSeries(userId: number): WeightPoint[] {
	return db()
		.prepare(
			'SELECT date, weight FROM weights WHERE user_id = ? AND COALESCE(deleted, 0) = 0 AND weight IS NOT NULL ORDER BY date ASC'
		)
		.all(userId) as unknown as WeightPoint[];
}

export interface NewFoodLog {
	name: string;
	meal: string | null;
	quantity: number | null;
	units: string;
	calories: number | null;
	protein: number | null;
	fat: number | null;
	carbs: number | null;
	meta?: FoodLogMeta | null;
	/** HH:MM; brak = bieżąca godzina dla dzisiejszego wpisu, inaczej nieznana */
	eaten_time?: string | null;
	/** składniki szczegółowe dla całej porcji */
	nutrients?: Nutrients;
}

export interface FoodLogMeta {
	source?: 'text' | 'photo' | 'barcode' | 'search' | 'manual' | 'mcp';
	/** składniki; pola poza podstawowymi opisuje MealItem w meal.ts */
	items?: (FoodItem & Partial<MealItem>)[];
	note?: string | null;
	confidence?: string;
	/** klucz zdjęcia na S3 (np. fitdrift/food-photos/upload-...jpg) */
	photo_key?: string | null;
	/** porcja w sztukach — przy zmianie ilości przeliczamy etykietę jednostki */
	portion?: { label: string; grams: number };
	brand?: string | null;
	/** wpis przyjęty „w tle” (auto-akcept ze zdjęcia) — bez potwierdzenia przez użytkownika */
	auto?: boolean;
	/** niepewny szacunek czeka na spojrzenie użytkownika (i tak liczy się do dnia) */
	review?: boolean;
	/** użytkownik potwierdził cały wpis */
	verified?: boolean;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isDate(v: unknown): v is string {
	return typeof v === 'string' && DATE_RE.test(v);
}

/** Dzisiejsza data w strefie Europe/Warsaw (toISOString dawał UTC — wpisy po północy lądowały na wczoraj). */
export function localDate(d = new Date()): string {
	return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw' }).format(d);
}

/** Bieżąca godzina HH:MM w strefie Europe/Warsaw. */
export function localTime(d = new Date()): string {
	return new Intl.DateTimeFormat('pl-PL', { timeZone: 'Europe/Warsaw', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
}

export function addDays(date: string, n: number): string {
	const [y, m, d] = date.split('-').map(Number);
	return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export interface DayPoint {
	date: string;
	kcal: number;
	protein: number;
	carbs: number;
	fat: number;
	entries: number;
}

/** Sumy dzienne z `days` dni kończących się na `to` (dni bez wpisów = zera, entries 0). */
export function dailySeries(userId: number, to: string, days: number): DayPoint[] {
	const from = addDays(to, -(days - 1));
	const rows = db()
		.prepare(
			`SELECT date, SUM(calories) AS kcal, SUM(protein) AS protein, SUM(carbs) AS carbs,
              SUM(fat) AS fat, COUNT(*) AS entries
       FROM food_logs WHERE user_id = ? AND deleted = 0 AND date BETWEEN ? AND ?
       GROUP BY date`
		)
		.all(userId, from, to) as unknown as Record<keyof DayPoint, number | null>[];
	const byDate = new Map(rows.map((r) => [r.date as unknown as string, r]));
	const out: DayPoint[] = [];
	for (let i = 0; i < days; i++) {
		const date = addDays(from, i);
		const r = byDate.get(date);
		out.push({
			date,
			kcal: Math.round(r?.kcal ?? 0),
			protein: Math.round(r?.protein ?? 0),
			carbs: Math.round(r?.carbs ?? 0),
			fat: Math.round(r?.fat ?? 0),
			entries: r?.entries ?? 0
		});
	}
	return out;
}

export interface HourPoint {
	hour: number;
	protein: number;
	carbs: number;
	fat: number;
	kcal: number;
	entries: number;
}

/**
 * Makro wg godziny posiłku: średnio na dzień (dzielone przez liczbę dni z wpisami z godziną).
 * Wpisy bez godziny (import z Lose It, dopisane wstecz) są pomijane i tylko liczone.
 */
export function hourlyMacros(userId: number, to: string, days: number) {
	const from = addDays(to, -(days - 1));
	const d = db();
	const rows = d
		.prepare(
			`SELECT CAST(substr(eaten_time, 1, 2) AS INTEGER) AS hour, SUM(protein) AS protein, SUM(carbs) AS carbs,
              SUM(fat) AS fat, SUM(calories) AS kcal, COUNT(*) AS entries
       FROM food_logs WHERE user_id = ? AND deleted = 0 AND date BETWEEN ? AND ? AND eaten_time IS NOT NULL
       GROUP BY hour`
		)
		.all(userId, from, to) as unknown as HourPoint[];
	const { n, untimed } = d
		.prepare(
			`SELECT COUNT(DISTINCT CASE WHEN eaten_time IS NOT NULL THEN date END) AS n,
              SUM(eaten_time IS NULL) AS untimed
       FROM food_logs WHERE user_id = ? AND deleted = 0 AND date BETWEEN ? AND ?`
		)
		.get(userId, from, to) as { n: number; untimed: number | null };
	const byHour = new Map(rows.map((r) => [r.hour, r]));
	const per = (v: number | null | undefined) => (n ? Math.round(((v ?? 0) / n) * 10) / 10 : 0);
	const hours: HourPoint[] = Array.from({ length: 24 }, (_, hour) => {
		const r = byHour.get(hour);
		return { hour, protein: per(r?.protein), carbs: per(r?.carbs), fat: per(r?.fat), kcal: per(r?.kcal), entries: r?.entries ?? 0 };
	});
	return { hours, days: n, untimed: untimed ?? 0 };
}

export function insertFoodLog(userId: number, e: NewFoodLog, date = localDate()): { id: number; date: string } {
	const info = db()
		.prepare(
			`INSERT INTO food_logs (user_id, date, name, meal, quantity, units, calories, protein, fat, carbs, deleted, meta, eaten_time, logged_at,
         ${NUTRIENT_KEYS.join(', ')})
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ${NUTRIENT_KEYS.map(() => '?').join(', ')})`
		)
		.run(
			userId,
			date,
			e.name,
			e.meal,
			e.quantity,
			e.units,
			e.calories,
			e.protein,
			e.fat,
			e.carbs,
			e.meta ? JSON.stringify(e.meta) : null,
			// wpis „na teraz” dostaje bieżącą godzinę; dopisany wstecz do innego dnia — nieznaną
			e.eaten_time !== undefined ? e.eaten_time : date === localDate() ? localTime() : null,
			new Date().toISOString(),
			...NUTRIENT_KEYS.map((k) => e.nutrients?.[k] ?? null)
		);
	return { id: Number(info.lastInsertRowid), date };
}

const SCALED = ['calories', 'protein', 'fat', 'carbs', 'cholesterol', ...NUTRIENT_KEYS] as const;

/** Zmienia ilość wpisu i proporcjonalnie przelicza wartości odżywcze (także składniki w meta). */
export function rescaleFoodLog(userId: number, id: number, quantity: number): boolean {
	const row = db()
		.prepare(`SELECT quantity, units, meta, ${SCALED.join(', ')} FROM food_logs WHERE id = ? AND user_id = ? AND deleted = 0`)
		.get(id, userId) as Record<string, number | string | null> | undefined;
	if (!row || typeof row.quantity !== 'number' || row.quantity <= 0) return false;
	const k = quantity / row.quantity;
	const r1 = (v: number) => Math.round(v * 10) / 10;

	let meta: FoodLogMeta | null = null;
	try {
		meta = typeof row.meta === 'string' ? JSON.parse(row.meta) : null;
	} catch {
		meta = null;
	}
	if (meta?.items) {
		meta.items = meta.items.map((it) => ({
			...it,
			grams: r1(it.grams * k),
			calories: r1(it.calories * k),
			protein_g: r1(it.protein_g * k),
			fat_g: r1(it.fat_g * k),
			carbs_g: r1(it.carbs_g * k),
			...(it.nutrients ? { nutrients: scaleNutrients(it.nutrients, k) } : {})
		}));
	}
	const units = meta?.portion ? `${meta.portion.label} (${Math.round(quantity * meta.portion.grams)} g)` : row.units;

	const sets = SCALED.map((c) => `${c} = CASE WHEN ${c} IS NULL THEN NULL ELSE ROUND(${c} * ?, 1) END`).join(', ');
	db()
		.prepare(`UPDATE food_logs SET quantity = ?, units = ?, meta = ?, ${sets} WHERE id = ? AND user_id = ?`)
		.run(quantity, units, meta ? JSON.stringify(meta) : (row.meta as string | null), ...SCALED.map(() => k), id, userId);
	return true;
}

/** Ustawia godzinę posiłku (HH:MM) albo ją czyści (null). */
export function setEatenTime(userId: number, id: number, time: string | null): boolean {
	return (
		db().prepare('UPDATE food_logs SET eaten_time = ? WHERE id = ? AND user_id = ? AND deleted = 0').run(time, id, userId)
			.changes > 0
	);
}

export function deleteFoodLog(userId: number, id: number): boolean {
	return (
		db().prepare('UPDATE food_logs SET deleted = 1 WHERE id = ? AND user_id = ? AND deleted = 0').run(id, userId)
			.changes > 0
	);
}

export function upsertWeight(userId: number, date: string, weight: number): void {
	db()
		.prepare(
			`INSERT INTO weights (user_id, date, weight, updated_at, deleted) VALUES (?, ?, ?, ?, 0)
       ON CONFLICT(user_id, date) DO UPDATE SET weight = excluded.weight, updated_at = excluded.updated_at, deleted = 0`
		)
		.run(userId, date, weight, new Date().toISOString());
}

export function deleteWeight(userId: number, date: string): boolean {
	return (
		db().prepare('UPDATE weights SET deleted = 1 WHERE user_id = ? AND date = ? AND deleted = 0').run(userId, date)
			.changes > 0
	);
}

export interface Settings {
	/** Cel: kalorie dziennie co najwyżej tyle. */
	budget_kcal: number;
	/** Cel: białko dziennie co najmniej tyle (g). */
	protein_min_g: number | null;
	/** Cele: węglowodany i tłuszcz dziennie co najwyżej tyle (g); opcjonalne. */
	carbs_max_g: number | null;
	fat_max_g: number | null;
	goal_weight: number | null;
	sex: 'male' | 'female';
	birth_date: string | null;
	height_cm: number;
	/** Motyw kolorystyczny interfejsu. */
	theme: Theme;
	/** Język nowych widoków. */
	lang: Lang;
	/** Które szacunki zapisane w tle oznaczać do sprawdzenia. */
	review: ReviewLevel;
}

export const LANGS = ['pl', 'en'] as const;
export type Lang = (typeof LANGS)[number];
/** never = przyjmuj wszystko, low = tylko niepewne, medium = niepewne i średnie, always = każdy */
export const REVIEW_LEVELS = ['never', 'low', 'medium', 'always'] as const;
export type ReviewLevel = (typeof REVIEW_LEVELS)[number];
export const THEMES = ['default', 'pink', 'rhoe'] as const;
export type Theme = (typeof THEMES)[number];

const NUMERIC_KEYS = ['budget_kcal', 'protein_min_g', 'carbs_max_g', 'fat_max_g', 'goal_weight', 'height_cm'] as const;
export type NumericSetting = (typeof NUMERIC_KEYS)[number];

export function getSettings(userId: number): Settings {
	const rows = db().prepare('SELECT key, value FROM settings WHERE user_id = ?').all(userId) as unknown as {
		key: string;
		value: string;
	}[];
	const m = new Map(rows.map((r) => [r.key, r.value]));
	const num = (v: string | undefined) => (v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
	return {
		budget_kcal: num(m.get('budget_kcal')) ?? 2000,
		protein_min_g: num(m.get('protein_min_g')),
		carbs_max_g: num(m.get('carbs_max_g')),
		fat_max_g: num(m.get('fat_max_g')),
		goal_weight: num(m.get('goal_weight')),
		sex: m.get('sex') === 'female' ? 'female' : 'male',
		birth_date: m.get('birth_date') ?? null,
		height_cm: num(m.get('height_cm')) ?? 175,
		theme: (THEMES as readonly string[]).includes(m.get('theme') ?? '') ? (m.get('theme') as Theme) : 'default',
		lang: m.get('lang') === 'en' ? 'en' : 'pl',
		review: (REVIEW_LEVELS as readonly string[]).includes(m.get('review') ?? '') ? (m.get('review') as ReviewLevel) : 'low'
	};
}

export function setSetting(userId: number, key: keyof Settings, value: number | string | null): void {
	if (value == null) db().prepare('DELETE FROM settings WHERE user_id = ? AND key = ?').run(userId, key);
	else
		db()
			.prepare(
				'INSERT INTO settings (user_id, key, value) VALUES (?, ?, ?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value'
			)
			.run(userId, key, String(value));
}

export function ageOn(birth: string, date: string): number {
	const [by, bm, bd] = birth.split('-').map(Number);
	const [y, mo, d] = date.split('-').map(Number);
	return y - by - (mo < bm || (mo === bm && d < bd) ? 1 : 0);
}

/**
 * Propozycje celów (do akceptacji przez użytkownika, nie ustawiane automatycznie):
 * BMR wzorem Mifflin-St Jeor, TDEE = BMR × współczynnik aktywności, białko 1.6–2.2 g/kg.
 */
export function goalSuggestions(s: Settings, weight: number | null, today: string) {
	if (weight == null || s.birth_date == null) return null;
	const age = ageOn(s.birth_date, today);
	const bmr = 10 * weight + 6.25 * s.height_cm - 5 * age + (s.sex === 'male' ? 5 : -161);
	const r = (v: number, step: number) => Math.round(v / step) * step;
	return {
		age,
		weight,
		bmr: Math.round(bmr),
		tdee: {
			sedentary: r(bmr * 1.2, 10),
			light: r(bmr * 1.375, 10),
			moderate: r(bmr * 1.55, 10)
		},
		protein: { low: r(weight * 1.6, 5), high: r(weight * 2.2, 5) }
	};
}
