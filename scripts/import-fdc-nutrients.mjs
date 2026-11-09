#!/usr/bin/env node
/**
 * import-fdc-nutrients.mjs — dopisuje do basic_foods składniki szczegółowe (cukry, błonnik, kwasy
 * tłuszczowe, sód, minerały, witaminy) na 100 g, jako JSON w kolumnie `nutrients`.
 * Nie kasuje tabeli (zostają tłumaczenia name_pl i porcje). Numery składników USDA — src/lib/nutrients.ts.
 * Użycie: node scripts/import-fdc-nutrients.mjs [ścieżka do bazy]
 */
import { DatabaseSync } from 'node:sqlite';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const envPath = resolve(__dirname, '../.env');
if (existsSync(envPath)) {
	try { process.loadEnvFile(envPath); } catch { /* env może już być w środowisku */ }
}
const KEY = process.env.FDC_API_KEY ?? '';
if (!KEY || KEY === 'DEMO_KEY') {
	console.error('Brak FDC_API_KEY w .env');
	process.exit(1);
}

// klucz → numer składnika USDA (zgodnie z NUTRIENTS w src/lib/nutrients.ts)
const USDA = {
	sugars: '269', fiber: '291', sat_fat: '606', mono_fat: '645', poly_fat: '646',
	sodium: '307', potassium: '306', calcium: '301', magnesium: '304', iron: '303', zinc: '309',
	vit_c: '401', vit_d: '328', vit_b12: '418'
};

const DB_PATH = process.argv[2] ?? join(__dirname, '../data/fitdrift.db');
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA busy_timeout = 10000;');
const cols = db.prepare('PRAGMA table_info(basic_foods)').all();
if (!cols.some((c) => c.name === 'nutrients')) db.exec('ALTER TABLE basic_foods ADD COLUMN nutrients TEXT');
const update = db.prepare('UPDATE basic_foods SET nutrients = ? WHERE fdc_id = ?');

async function fetchPage(dataType, page, size) {
	const url = `https://api.nal.usda.gov/fdc/v1/foods/list?dataType=${encodeURIComponent(dataType)}&pageSize=${size}&pageNumber=${page}&api_key=${KEY}`;
	for (let attempt = 1; ; attempt++) {
		const res = await fetch(url, { headers: { 'User-Agent': 'FitDrift/0.1' } });
		if (res.ok) return res.json();
		if (attempt >= 4) throw new Error(`HTTP ${res.status} (${dataType} strona ${page})`);
		await new Promise((r) => setTimeout(r, 2000 * attempt));
	}
}

function extract(food) {
	const byNumber = new Map((food.foodNutrients ?? []).map((n) => [String(n.number), n.amount]));
	const out = {};
	for (const [key, num] of Object.entries(USDA)) {
		const v = byNumber.get(num);
		if (typeof v === 'number' && Number.isFinite(v) && v >= 0) out[key] = Math.round(v * 1000) / 1000;
	}
	return out;
}

let updated = 0;
for (const dataType of ['Foundation', 'SR Legacy']) {
	const size = 200;
	for (let page = 1; page <= 200; page++) {
		const foods = await fetchPage(dataType, page, size);
		if (!Array.isArray(foods) || foods.length === 0) break;
		db.exec('BEGIN');
		for (const f of foods) {
			const n = extract(f);
			if (Object.keys(n).length) updated += Number(update.run(JSON.stringify(n), f.fdcId).changes);
		}
		db.exec('COMMIT');
		console.log(`  ${dataType} strona ${page}: ${foods.length} produktów (zaktualizowano łącznie ${updated})`);
		if (foods.length < size) break;
	}
}
const { c } = db.prepare('SELECT COUNT(*) c FROM basic_foods WHERE nutrients IS NOT NULL').get();
console.log(`\nGotowe. basic_foods ze składnikami szczegółowymi: ${c}`);
db.close();
