#!/usr/bin/env node
/**
 * import-loseit.mjs — import eksportu Lose It (CSV) do SQLite (fitdrift.db).
 *
 * Dane źródłowe: $LOSEIT_DIR (domyślnie ~/pro/lose-it)
 * Baza:          $FITDRIFT_DB (domyślnie apps/fitdrift/data/fitdrift.db)
 *
 * Uruchomienie: node scripts/import-loseit.mjs
 * Idempotentny: kasuje i odtwarza tabele przy każdym uruchomieniu.
 */
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, existsSync, readdirSync, mkdirSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';

const __dirname = dirname(fileURLToPath(import.meta.url));
const APP_DIR = resolve(__dirname, '..');
const DATA_DIR = process.env.LOSEIT_DIR || resolve(homedir(), 'pro/lose-it');
const DB_PATH = process.env.FITDRIFT_DB || join(APP_DIR, 'data', 'fitdrift.db');

// ---------------------------------------------------------------------------
// CSV parser (RFC 4180: cudzysłowy, escape "", \r\n)
// ---------------------------------------------------------------------------
function parseCSV(text) {
	const rows = [];
	let row = [], field = '', inQuotes = false;
	for (let i = 0; i < text.length; i++) {
		const c = text[i];
		if (inQuotes) {
			if (c === '"') {
				if (text[i + 1] === '"') { field += '"'; i++; }
				else inQuotes = false;
			} else field += c;
		} else {
			if (c === '"') inQuotes = true;
			else if (c === ',') { row.push(field); field = ''; }
			else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
			else if (c === '\r') { /* skip */ }
			else field += c;
		}
	}
	if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }
	return rows;
}

function readCSV(relPath) {
	const p = join(DATA_DIR, relPath);
	if (!existsSync(p)) throw new Error(`Brak pliku: ${p}`);
	// strip BOM
	return readFileSync(p, 'utf8').replace(/^\uFEFF/, '');
}

function rowsOf(relPath) {
	const text = readCSV(relPath);
	const rows = parseCSV(text);
	if (rows.length === 0) return { header: [], data: [] };
	return { header: rows[0], data: rows.slice(1) };
}

// ---------------------------------------------------------------------------
// Helpers wartości
// ---------------------------------------------------------------------------
const isNA = (v) => v === '' || v === 'n/a' || v === 'N/A';
function toNum(v) { return isNA(v) ? null : Number(v); }
function toBool(v) { return v === 'true' || v === '1' || v === 1 ? 1 : 0; }
function toStr(v) { return isNA(v) ? null : String(v); }

// Lose It używa formatu MM/DD/YYYY — normalizuj do ISO (YYYY-MM-DD).
function toDate(v) {
	if (isNA(v)) return null;
	const m = String(v).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
	if (m) {
		const [_, mm, dd, yyyy] = m;
		return `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
	}
	return String(v); // zostaw jak jest (może być timestamp)
}

// ---------------------------------------------------------------------------
// DB
// ---------------------------------------------------------------------------
mkdirSync(dirname(DB_PATH), { recursive: true });
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

const SCHEMA = `
CREATE TABLE profile (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE weights (date TEXT PRIMARY KEY, weight REAL, updated_at TEXT, deleted INTEGER);
CREATE TABLE food_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT, name TEXT, icon TEXT, meal TEXT,
  quantity REAL, units TEXT, calories REAL, deleted INTEGER,
  fat REAL, protein REAL, carbs REAL, sat_fat REAL, sugars REAL,
  fiber REAL, cholesterol REAL, sodium REAL
);
CREATE INDEX idx_food_logs_date ON food_logs(date);
CREATE TABLE daily_calorie_summary (date TEXT PRIMARY KEY, food_cals REAL, exercise_cals REAL, budget_cals REAL, eer REAL);
CREATE TABLE macro_budgets (date TEXT, macro TEXT, value REAL, secondary REAL, updated_at TEXT, PRIMARY KEY(date, macro));
CREATE TABLE custom_foods (
  unique_id TEXT PRIMARY KEY, name TEXT, brand TEXT, image TEXT,
  quantity REAL, measure TEXT, calories REAL,
  fat REAL, protein REAL, carbs REAL, sat_fat REAL, sugars REAL,
  fiber REAL, cholesterol REAL, sodium REAL
);
CREATE TABLE active_food_servings (food_unique_id TEXT, measure TEXT, quantity REAL, base_multiplier REAL, created TEXT, last_updated TEXT, deleted INTEGER);
CREATE TABLE body_fat (date TEXT PRIMARY KEY, value REAL, secondary REAL, updated_at TEXT);
CREATE TABLE steps (date TEXT PRIMARY KEY, value REAL, secondary REAL, updated_at TEXT);
CREATE TABLE exercise_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT, name TEXT, icon TEXT, type TEXT, quantity REAL, units TEXT, calories REAL, deleted INTEGER);
CREATE TABLE daily_values (date TEXT, name TEXT, value TEXT);
CREATE TABLE recipes (
  unique_id TEXT PRIMARY KEY, name TEXT, quantity REAL, measure TEXT, author TEXT, image_name TEXT, calories REAL,
  fat REAL, protein REAL, carbs REAL, sat_fat REAL, sugars REAL, fiber REAL, cholesterol REAL, sodium REAL
);
CREATE TABLE food_photos (token TEXT PRIMARY KEY, date TEXT, meal_type TEXT, visibility TEXT, deleted INTEGER, last_updated INTEGER);
`;

db.exec(SCHEMA);

// ---------------------------------------------------------------------------
// Mapowanie CSV -> tabele (typowane, rdzeń)
// ---------------------------------------------------------------------------
function insert(table, cols, rows, mapRow) {
	const stmt = db.prepare(`INSERT INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`);
	db.exec('BEGIN');
	for (const r of rows) {
		if (r.length === 0 || (r.length === 1 && r[0] === '')) continue;
		stmt.run(...mapRow(r));
	}
	db.exec('COMMIT');
}

// profile.csv
{
	const { data } = rowsOf('profile.csv');
	insert('profile', ['key', 'value'], data, (r) => [r[0], r[1]]);
}

// weights.csv: Date,Weight,Last Updated,Deleted
{
	const { data } = rowsOf('weights.csv');
	insert('weights', ['date', 'weight', 'updated_at', 'deleted'], data,
		(r) => [toDate(r[0]), toNum(r[1]), toStr(r[2]), toBool(r[3])]);
}

// food-logs.csv
{
	const { data } = rowsOf('food-logs.csv');
	insert('food_logs',
		['date', 'name', 'icon', 'meal', 'quantity', 'units', 'calories', 'deleted', 'fat', 'protein', 'carbs', 'sat_fat', 'sugars', 'fiber', 'cholesterol', 'sodium'],
		data, (r) => [toDate(r[0]), toStr(r[1]), toStr(r[2]), toStr(r[3]), toNum(r[4]), toStr(r[5]), toNum(r[6]), toBool(r[7]), toNum(r[8]), toNum(r[9]), toNum(r[10]), toNum(r[11]), toNum(r[12]), toNum(r[13]), toNum(r[14]), toNum(r[15])]);
}

// daily-calorie-summary.csv: Date,Food cals,Exercise cals,Budget cals,EER
{
	const { data } = rowsOf('daily-calorie-summary.csv');
	insert('daily_calorie_summary', ['date', 'food_cals', 'exercise_cals', 'budget_cals', 'eer'], data,
		(r) => [toDate(r[0]), toNum(r[1]), toNum(r[2]), toNum(r[3]), toNum(r[4])]);
}

// macro budgets: carbohydrates(g).csv / fat(g).csv / protein(g).csv -> Date,Value,Secondary Value,Last Updated
for (const [file, macro] of [['carbohydrates(g).csv', 'carbs'], ['fat(g).csv', 'fat'], ['protein(g).csv', 'protein']]) {
	const { data } = rowsOf(file);
	insert('macro_budgets', ['date', 'macro', 'value', 'secondary', 'updated_at'], data,
		(r) => [toDate(r[0]), macro, toNum(r[1]), toNum(r[2]), toStr(r[3])]);
}

// custom-foods.csv
{
	const { data } = rowsOf('custom-foods.csv');
	insert('custom_foods',
		['name', 'unique_id', 'brand', 'image', 'quantity', 'measure', 'calories', 'fat', 'protein', 'carbs', 'sat_fat', 'sugars', 'fiber', 'cholesterol', 'sodium'],
		data, (r) => [toStr(r[0]), toStr(r[1]), toStr(r[2]), toStr(r[3]), toNum(r[4]), toStr(r[5]), toNum(r[6]), toNum(r[7]), toNum(r[8]), toNum(r[9]), toNum(r[10]), toNum(r[11]), toNum(r[12]), toNum(r[13]), toNum(r[14])]);
}

// active-food-servings.csv: FoodUniqueId,Measure,Quantity,BaseMultiplier,Created,LastUpdated,Deleted
{
	const { data } = rowsOf('active-food-servings.csv');
	insert('active_food_servings', ['food_unique_id', 'measure', 'quantity', 'base_multiplier', 'created', 'last_updated', 'deleted'], data,
		(r) => [toStr(r[0]), toStr(r[1]), toNum(r[2]), toNum(r[3]), toStr(r[4]), toStr(r[5]), toBool(r[6])]);
}

// body-fat.csv: Date,Value,Secondary Value,Last Updated
{
	const { data } = rowsOf('body-fat.csv');
	insert('body_fat', ['date', 'value', 'secondary', 'updated_at'], data,
		(r) => [toDate(r[0]), toNum(r[1]), toNum(r[2]), toStr(r[3])]);
}

// steps.csv
{
	const { data } = rowsOf('steps.csv');
	insert('steps', ['date', 'value', 'secondary', 'updated_at'], data,
		(r) => [toDate(r[0]), toNum(r[1]), toNum(r[2]), toStr(r[3])]);
}

// exercise-logs.csv: Date,Name,Icon,Type,Quantity,Units,Calories,Deleted
{
	const { data } = rowsOf('exercise-logs.csv');
	insert('exercise_logs', ['date', 'name', 'icon', 'type', 'quantity', 'units', 'calories', 'deleted'], data,
		(r) => [toDate(r[0]), toStr(r[1]), toStr(r[2]), toStr(r[3]), toNum(r[4]), toStr(r[5]), toNum(r[6]), toBool(r[7])]);
}

// daily-values.csv: Date,Name,Value
{
	const { data } = rowsOf('daily-values.csv');
	insert('daily_values', ['date', 'name', 'value'], data,
		(r) => [toDate(r[0]), toStr(r[1]), toStr(r[2])]);
}

// recipes.csv
{
	const { data } = rowsOf('recipes.csv');
	insert('recipes',
		['name', 'unique_id', 'quantity', 'measure', 'author', 'image_name', 'calories', 'fat', 'protein', 'carbs', 'sat_fat', 'sugars', 'fiber', 'cholesterol', 'sodium'],
		data, (r) => [toStr(r[0]), toStr(r[1]), toNum(r[2]), toStr(r[3]), toStr(r[4]), toStr(r[5]), toNum(r[6]), toNum(r[7]), toNum(r[8]), toNum(r[9]), toNum(r[10]), toNum(r[11]), toNum(r[12]), toNum(r[13]), toNum(r[14])]);
}

// food-photos/food-photos.csv: Date,Meal Type,Visibility,Token,Deleted,Last Updated
{
	const { data } = rowsOf('food-photos/food-photos.csv');
	insert('food_photos', ['date', 'meal_type', 'visibility', 'token', 'deleted', 'last_updated'], data,
		(r) => [toDate(r[0]), toStr(r[1]), toStr(r[2]), toStr(r[3]), toBool(r[4]), Number(r[5]) || null]);
}

// ---------------------------------------------------------------------------
// Generic import pozostałych (metadanych) — tabela z kolumn TEXT
// ---------------------------------------------------------------------------
function sanitize(name) {
	return name
		.replace(/\.csv$/i, '')
		.toLowerCase()
		.replace(/\([^)]*\)/g, '')
		.replace(/[^a-z0-9]+/g, '_')
		.replace(/^_+|_+$/g, '');
}

const GENERIC_FILES = [
	'achievements.csv',
	'achievement-actions.csv',
	'course-progress.csv',
	'custom-exercises.csv',
	'fasting-logs.csv',
	'fasting-schedules.csv',
	'notes.csv',
	'weight-loss-medication-logs.csv',
	'progress-photos/progress-photos.csv',
	'lab-reports/lab-report-entries.csv'
];

for (const file of GENERIC_FILES) {
	const { header, data } = rowsOf(file);
	if (header.length === 0) continue;
	const table = sanitize(file);
	const cols = header.map((h, i) => sanitize(h) || `col_${i}`);
	// unikalność nazw kolumn
	const seen = new Set();
	const uniqCols = cols.map((c) => { let n = c, k = 1; while (seen.has(n)) { n = `${c}_${k++}`; } seen.add(n); return n; });
	db.exec(`CREATE TABLE IF NOT EXISTS ${table} (${uniqCols.map((c) => `${c} TEXT`).join(', ')})`);
	insert(table, uniqCols, data, (r) => uniqCols.map((_, i) => (r[i] === undefined || isNA(r[i]) ? null : String(r[i]))));
}

// ---------------------------------------------------------------------------
// Podsumowanie
// ---------------------------------------------------------------------------
function count(table) {
	try { return db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get().c; } catch { return '?'; }
}

console.log(`Baza: ${DB_PATH}`);
console.log(`Źródło: ${DATA_DIR}`);
console.log('--- import OK ---');
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
for (const t of tables) {
	console.log(`  ${t.name.padEnd(28)} ${String(count(t.name)).padStart(6)} wierszy`);
}
db.close();
