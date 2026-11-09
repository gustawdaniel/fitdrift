#!/usr/bin/env node
/**
 * import-fdc.mjs — pobiera podstawowe produkty USDA FDC (Foundation + SR Legacy)
 * z wartościami odżywczymi i zapisuje do SQLite (tabela basic_foods).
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

const DB_PATH = join(__dirname, '../data/fitdrift.db');
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec(`
CREATE TABLE IF NOT EXISTS basic_foods (
  fdc_id INTEGER PRIMARY KEY,
  name_en TEXT,
  name_pl TEXT,
  category TEXT,
  data_type TEXT,
  kcal REAL,
  protein REAL,
  fat REAL,
  carbs REAL
);`);
db.exec('DELETE FROM basic_foods;');

function extractMacro(food) {
	const ns = food.foodNutrients ?? [];
	const energies = ns.filter((x) => x.name === 'Energy');
	const kcalEntry = energies.find((x) => (x.unitName || '').toUpperCase().includes('KCAL')) ?? energies[0];
	let kcal = null;
	if (kcalEntry) {
		const unit = (kcalEntry.unitName || '').toUpperCase();
		kcal = unit.includes('KJ') ? kcalEntry.amount / 4.184 : kcalEntry.amount;
	}
	const g = (nm) => {
		const e = ns.find((x) => x.name === nm);
		return e ? e.amount : null;
	};
	return { kcal, protein: g('Protein'), fat: g('Total lipid (fat)'), carbs: g('Carbohydrate, by difference') };
}

async function fetchPage(dataType, page, size) {
	const url = `https://api.nal.usda.gov/fdc/v1/foods/list?dataType=${dataType}&pageSize=${size}&pageNumber=${page}&api_key=${KEY}`;
	const res = await fetch(url, { headers: { 'User-Agent': 'FitDrift/0.1' } });
	if (!res.ok) throw new Error(`HTTP ${res.status} (${dataType} page ${page})`);
	return res.json();
}

const insert = db.prepare(
	'INSERT OR REPLACE INTO basic_foods (fdc_id, name_en, category, data_type, kcal, protein, fat, carbs) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
);

async function importDataType(dataType, pageSize = 200) {
	let page = 1;
	let total = 0;
	// eslint-disable-next-line no-constant-condition
	while (true) {
		const foods = await fetchPage(dataType, page, pageSize);
		if (!Array.isArray(foods) || foods.length === 0) break;
		db.exec('BEGIN');
		for (const f of foods) {
			const m = extractMacro(f);
			if (m.kcal == null) continue;
			insert.run(
				f.fdcId,
				f.description ?? '',
				f.foodCategory ?? null,
				f.dataType ?? dataType,
				Math.round(m.kcal * 10) / 10,
				m.protein != null ? Math.round(m.protein * 10) / 10 : null,
				m.fat != null ? Math.round(m.fat * 10) / 10 : null,
				m.carbs != null ? Math.round(m.carbs * 10) / 10 : null
			);
		}
		db.exec('COMMIT');
		total += foods.length;
		console.log(`  ${dataType} strona ${page}: +${foods.length} (łącznie ${total})`);
		if (foods.length < pageSize) break;
		page += 1;
		if (page > 200) break; // bezpiecznik
	}
	return total;
}

console.log('Pobieram Foundation…');
const foundation = await importDataType('Foundation');
console.log('Pobieram SR Legacy…');
const legacy = await importDataType('SR Legacy');

const count = db.prepare('SELECT COUNT(*) c FROM basic_foods').get().c;
console.log(`\nGotowe. basic_foods: ${count} wierszy (Foundation ${foundation}, SR Legacy ${legacy})`);
console.log(`Baza: ${DB_PATH}`);
db.close();
