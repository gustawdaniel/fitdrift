import { DatabaseSync } from 'node:sqlite';
import { NUTRIENT_KEYS, scaleNutrients, type Nutrients } from '../nutrients';
import type { MealItem } from '../meal';
import type { FoodItem } from '../types';
import { createPointTables, decodeValue, migratePoints, pointWriter, type FitnessPoint, type Stored } from './fitnessPoints';
import { warsawMidnightMs } from './warsaw';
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
			last_used_at TEXT,
			scope TEXT NOT NULL DEFAULT 'full'
		)`);
		// zakres tokenu: 'full' albo 'read'; tokeny sprzed tej kolumny zachowują pełny dostęp
		const tokenCols = _db.prepare('PRAGMA table_info(api_tokens)').all() as { name: string }[];
		if (!tokenCols.some((c) => c.name === 'scope')) _db.exec("ALTER TABLE api_tokens ADD COLUMN scope TEXT NOT NULL DEFAULT 'full'");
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
		// opcjonalna synchronizacja danych z Google Fit (googleFit.ts)
		_db.exec(`CREATE TABLE IF NOT EXISTS google_fit_tokens (
			user_id INTEGER PRIMARY KEY,
			refresh_token TEXT NOT NULL,
			access_token TEXT,
			expires_at INTEGER,
			scopes TEXT,
			last_sync_at TEXT,
			last_error TEXT,
			connected_at TEXT NOT NULL
		)`);
		const gftCols = _db.prepare('PRAGMA table_info(google_fit_tokens)').all() as { name: string }[];
		if (!gftCols.some((c) => c.name === 'scopes')) _db.exec('ALTER TABLE google_fit_tokens ADD COLUMN scopes TEXT');
		_db.exec(`CREATE TABLE IF NOT EXISTS fitness_daily (
			user_id INTEGER NOT NULL,
			date TEXT NOT NULL,
			steps INTEGER,
			calories_expended REAL,
			distance_m REAL,
			active_minutes INTEGER,
			heart_points REAL,
			body_fat_pct REAL,
			height_cm REAL,
			hr_avg REAL,
			hr_min REAL,
			hr_max REAL,
			sleep_minutes INTEGER,
			spo2_avg REAL,
			bp_sys REAL,
			bp_dia REAL,
			temp_c REAL,
			updated_at TEXT NOT NULL,
			PRIMARY KEY (user_id, date)
		)`);
		_db.exec(`CREATE TABLE IF NOT EXISTS fitness_sessions (
			user_id INTEGER NOT NULL,
			session_id TEXT NOT NULL,
			date TEXT NOT NULL,
			kind TEXT NOT NULL,
			activity_type INTEGER NOT NULL,
			activity_name TEXT NOT NULL,
			name TEXT,
			start_at TEXT NOT NULL,
			end_at TEXT NOT NULL,
			duration_min INTEGER NOT NULL,
			updated_at TEXT NOT NULL,
			PRIMARY KEY (user_id, session_id)
		)`);
		_db.exec('CREATE INDEX IF NOT EXISTS fitness_sessions_user_date ON fitness_sessions (user_id, date DESC)');
		createPointTables(_db);
		migratePoints(_db);
		// kroki godzina po godzinie (cała historia)
		_db.exec(`CREATE TABLE IF NOT EXISTS fitness_hourly (
			user_id INTEGER NOT NULL, date TEXT NOT NULL, hour INTEGER NOT NULL, steps INTEGER NOT NULL,
			PRIMARY KEY (user_id, date, hour)
		) WITHOUT ROWID`);
		// skąd jest waga: NULL = wpisana ręcznie, 'fit' = z Google Fit
		if (!(_db.prepare('PRAGMA table_info(weights)').all() as { name: string }[]).some((c) => c.name === 'source')) _db.exec('ALTER TABLE weights ADD COLUMN source TEXT');
		// każde ważenie spoza Google Fit z dokładnym czasem; `weights` trzyma tylko jedną wartość na dzień
		_db.exec(`CREATE TABLE IF NOT EXISTS weigh_ins (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			user_id INTEGER NOT NULL,
			date TEXT NOT NULL,
			measured_at TEXT,
			weight REAL NOT NULL,
			source TEXT NOT NULL,
			created_at TEXT NOT NULL,
			deleted INTEGER NOT NULL DEFAULT 0
		)`);
		_db.exec('CREATE INDEX IF NOT EXISTS weigh_ins_user_date ON weigh_ins (user_id, date)');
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
		d.prepare('DELETE FROM fitness_samples WHERE series IN (SELECT id FROM fitness_series WHERE user_id = ?)').run(userId);
		for (const t of ['food_logs', 'weights', 'weigh_ins', 'settings', 'sessions', 'api_tokens', 'ai_usage', 'pending_meals', 'meal_revisions', 'idempotency_keys', 'food_preferences', 'google_fit_tokens', 'fitness_daily', 'fitness_sessions', 'fitness_hourly', 'fitness_series']) {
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
       ON CONFLICT(user_id, date) DO UPDATE SET weight = excluded.weight, updated_at = excluded.updated_at, deleted = 0, source = NULL`
		)
		.run(userId, date, weight, new Date().toISOString());
}

/** Chwila (UTC, ISO) odpowiadająca dacie i godzinie HH:MM w strefie Europe/Warsaw; null, gdy taka godzina nie istnieje (zmiana czasu). */
export function warsawInstant(date: string, time: string): string | null {
	const hhmm = time.padStart(5, '0');
	for (const offset of ['+02:00', '+01:00']) {
		const d = new Date(`${date}T${hhmm}:00${offset}`);
		if (!Number.isNaN(d.getTime()) && localDate(d) === date && localTime(d) === hhmm) return d.toISOString();
	}
	return null;
}

/**
 * Ważenie spoza Google Fit: każde to nowy wiersz w `weigh_ins`, a `weights` dostaje wartość dnia.
 * Bez podanej chwili: dziś = teraz, dzień wstecz = godzina nieznana (null).
 */
export function recordWeighIn(userId: number, e: { date: string; weight: number; measuredAt?: string | null; source: 'web' | 'mcp' }): { measured_at: string | null } {
	const now = new Date();
	const measured_at = e.measuredAt ?? (e.date === localDate(now) ? now.toISOString() : null);
	const d = db();
	d.exec('BEGIN IMMEDIATE');
	try {
		d.prepare('INSERT INTO weigh_ins (user_id, date, measured_at, weight, source, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(userId, e.date, measured_at, e.weight, e.source, now.toISOString());
		upsertWeight(userId, e.date, Math.round(e.weight * 10) / 10);
		d.exec('COMMIT');
	} catch (err) {
		d.exec('ROLLBACK');
		throw err;
	}
	return { measured_at };
}

/** Waga z Google Fit: nie rusza wagi wpisanej ręcznie ani usuniętej przez użytkownika. */
export function upsertFitWeight(userId: number, date: string, weight: number): void {
	db()
		.prepare(
			`INSERT INTO weights (user_id, date, weight, updated_at, deleted, source) VALUES (?, ?, ?, ?, 0, 'fit')
       ON CONFLICT(user_id, date) DO UPDATE SET weight = excluded.weight, updated_at = excluded.updated_at
       WHERE weights.source = 'fit' AND COALESCE(weights.deleted, 0) = 0`
		)
		.run(userId, date, weight, new Date().toISOString());
}

/** Zapisuje kroki godzinowe; klucz mapy to `RRRR-MM-DD|godzina`. */
export function upsertFitnessHourly(userId: number, hours: Map<string, number>): void {
	if (!hours.size) return;
	const d = db();
	const stmt = d.prepare(
		`INSERT INTO fitness_hourly (user_id, date, hour, steps) VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id, date, hour) DO UPDATE SET steps = excluded.steps`
	);
	d.exec('BEGIN IMMEDIATE');
	try {
		for (const [key, steps] of hours) {
			const [date, hour] = key.split('|');
			stmt.run(userId, date, Number(hour), Math.round(steps));
		}
		d.exec('COMMIT');
	} catch (err) {
		d.exec('ROLLBACK');
		throw err;
	}
}

export function deleteWeight(userId: number, date: string): boolean {
	db().prepare('UPDATE weigh_ins SET deleted = 1 WHERE user_id = ? AND date = ? AND deleted = 0').run(userId, date);
	return (
		db().prepare('UPDATE weights SET deleted = 1 WHERE user_id = ? AND date = ? AND deleted = 0').run(userId, date)
			.changes > 0
	);
}

export interface FitnessDaily {
	date: string;
	steps: number | null;
	calories_expended: number | null;
	distance_m: number | null;
	active_minutes: number | null;
	heart_points: number | null;
	body_fat_pct: number | null;
	height_cm: number | null;
	hr_avg: number | null;
	hr_min: number | null;
	hr_max: number | null;
	sleep_minutes: number | null;
	spo2_avg: number | null;
	bp_sys: number | null;
	bp_dia: number | null;
	temp_c: number | null;
}

export interface FitnessSession {
	session_id: string;
	date: string;
	kind: 'workout' | 'sleep';
	activity_type: number;
	activity_name: string;
	name: string | null;
	start_at: string;
	end_at: string;
	duration_min: number;
}

const FITNESS_COLS = [
	'steps',
	'calories_expended',
	'distance_m',
	'active_minutes',
	'heart_points',
	'body_fat_pct',
	'height_cm',
	'hr_avg',
	'hr_min',
	'hr_max',
	'sleep_minutes',
	'spo2_avg',
	'bp_sys',
	'bp_dia',
	'temp_c'
] as const;

export function upsertFitnessDaily(userId: number, date: string, patch: Partial<Omit<FitnessDaily, 'date'>>): void {
	const now = new Date().toISOString();
	const vals = FITNESS_COLS.map((c) => patch[c] ?? null);
	if (vals.every((v) => v == null)) return;
	db()
		.prepare(
			`INSERT INTO fitness_daily (user_id, date, ${FITNESS_COLS.join(', ')}, updated_at)
       VALUES (?, ?, ${FITNESS_COLS.map(() => '?').join(', ')}, ?)
       ON CONFLICT(user_id, date) DO UPDATE SET
         ${FITNESS_COLS.map((c) => `${c} = COALESCE(excluded.${c}, fitness_daily.${c})`).join(', ')},
         updated_at = excluded.updated_at`
		)
		.run(userId, date, ...vals, now);
}

export function upsertFitnessSession(userId: number, s: FitnessSession): void {
	db()
		.prepare(
			`INSERT INTO fitness_sessions (user_id, session_id, date, kind, activity_type, activity_name, name, start_at, end_at, duration_min, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, session_id) DO UPDATE SET
         date = excluded.date, kind = excluded.kind, activity_type = excluded.activity_type,
         activity_name = excluded.activity_name, name = excluded.name,
         start_at = excluded.start_at, end_at = excluded.end_at, duration_min = excluded.duration_min,
         updated_at = excluded.updated_at`
		)
		.run(userId, s.session_id, s.date, s.kind, s.activity_type, s.activity_name, s.name, s.start_at, s.end_at, s.duration_min, new Date().toISOString());
}

export function fitnessDay(userId: number, date: string): { metrics: FitnessDaily | null; sessions: FitnessSession[] } {
	const metrics =
		(db()
			.prepare(`SELECT date, ${FITNESS_COLS.join(', ')} FROM fitness_daily WHERE user_id = ? AND date = ?`)
			.get(userId, date) as unknown as FitnessDaily | undefined) ?? null;
	const sessions = db()
		.prepare(
			`SELECT session_id, date, kind, activity_type, activity_name, name, start_at, end_at, duration_min
       FROM fitness_sessions WHERE user_id = ? AND date = ? ORDER BY start_at ASC`
		)
		.all(userId, date) as unknown as FitnessSession[];
	return { metrics, sessions };
}

export function fitnessRange(userId: number, from: string, to: string): { daily: FitnessDaily[]; sessions: FitnessSession[] } {
	const daily = db()
		.prepare(`SELECT date, ${FITNESS_COLS.join(', ')} FROM fitness_daily WHERE user_id = ? AND date BETWEEN ? AND ? ORDER BY date ASC`)
		.all(userId, from, to) as unknown as FitnessDaily[];
	const sessions = db()
		.prepare(
			`SELECT session_id, date, kind, activity_type, activity_name, name, start_at, end_at, duration_min
       FROM fitness_sessions WHERE user_id = ? AND date BETWEEN ? AND ? ORDER BY start_at DESC`
		)
		.all(userId, from, to) as unknown as FitnessSession[];
	return { daily, sessions };
}

/** Zapisuje partię surowych pomiarów w jednej transakcji; ten sam pomiar nadpisuje poprzedni. */
export function upsertFitnessPoints(userId: number, points: FitnessPoint[]): number {
	if (!points.length) return 0;
	const d = db();
	d.exec('BEGIN IMMEDIATE');
	try {
		const write = pointWriter(d, userId);
		for (const p of points) write(p);
		d.exec('COMMIT');
		return points.length;
	} catch (err) {
		d.exec('ROLLBACK');
		throw err;
	}
}

const seriesOf = (userId: number, dataType?: string) =>
	db()
		.prepare(`SELECT id, data_type, data_source FROM fitness_series WHERE user_id = ?${dataType ? ' AND data_type = ?' : ''} ORDER BY id`)
		.all(...(dataType ? [userId, dataType] : [userId])) as { id: number; data_type: string; data_source: string }[];
/** Granice dni (Europe/Warsaw) w nanosekundach: od początku `from` do końca `to`. */
const nsRange = (from?: string, to?: string) => [from ? BigInt(warsawMidnightMs(from)) * 1_000_000n : 0n, to ? BigInt(warsawMidnightMs(addDays(to, 1))) * 1_000_000n : 2n ** 62n] as const;

/** Pomiary jednego typu z pojedynczą wartością, rosnąco po czasie rozpoczęcia. */
export function fitnessSamples(userId: number, dataType: string, from?: string, to?: string): { startMs: number; endMs: number; value: number | null }[] {
	const [a, b] = nsRange(from, to);
	const stmt = db().prepare(
		`SELECT (end_ns - dur_ns) / 1000000 AS startMs, end_ns / 1000000 AS endMs, CASE WHEN typeof(v) = 'text' THEN NULL ELSE v END AS value
     FROM fitness_samples WHERE series = ? AND end_ns >= ? AND end_ns < ?`
	);
	return seriesOf(userId, dataType)
		.flatMap((s) => stmt.all(s.id, a, b) as { startMs: number; endMs: number; value: number | null }[])
		.sort((x, y) => x.startMs - y.startMs);
}

export function fitnessPointsRange(
	userId: number,
	from: string,
	to: string,
	dataType?: string,
	limit = 500
): { data_type: string; data_source: string; date: string; start_at: string; end_at: string; value: unknown }[] {
	const capped = Math.min(2000, Math.max(1, Math.round(limit)));
	const [a, b] = nsRange(from, to);
	const stmt = db().prepare(
		`SELECT (end_ns - dur_ns) / 1000000 AS startMs, end_ns / 1000000 AS endMs, v, typeof(v) AS kind
     FROM fitness_samples WHERE series = ? AND end_ns >= ? AND end_ns < ? ORDER BY end_ns DESC LIMIT ?`
	);
	return seriesOf(userId, dataType)
		.flatMap((s) => (stmt.all(s.id, a, b, capped) as { startMs: number; endMs: number; v: Stored; kind: string }[]).map((r) => ({ ...r, s })))
		.sort((x, y) => y.endMs - x.endMs)
		.slice(0, capped)
		.map((r) => ({
			data_type: r.s.data_type,
			data_source: r.s.data_source,
			date: localDate(new Date(r.endMs)),
			start_at: new Date(r.startMs).toISOString(),
			end_at: new Date(r.endMs).toISOString(),
			value: decodeValue(r.v, r.kind)
		}));
}

export function fitnessPointTypes(userId: number): { data_type: string; count: number }[] {
	return db()
		.prepare(
			`SELECT s.data_type, SUM((SELECT COUNT(*) FROM fitness_samples p WHERE p.series = s.id)) AS count
       FROM fitness_series s WHERE s.user_id = ? GROUP BY s.data_type ORDER BY count DESC`
		)
		.all(userId) as unknown as { data_type: string; count: number }[];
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
}

export const LANGS = ['pl', 'en'] as const;
export type Lang = (typeof LANGS)[number];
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
		lang: m.get('lang') === 'en' ? 'en' : 'pl'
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
