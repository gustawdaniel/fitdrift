#!/usr/bin/env node
/**
 * import-fdc-portions.mjs — pobiera z USDA FDC gramaturę porcji (np. "1 medium apple = 182 g")
 * dla produktów z basic_foods i zapisuje do tabeli food_portions.
 * Idempotentny: pomija produkty, które mają już porcje (--force pobiera wszystko od nowa).
 */
import { DatabaseSync } from 'node:sqlite';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
process.loadEnvFile(resolve(__dirname, '../.env'));
const KEY = process.env.FDC_API_KEY ?? '';
if (!KEY || KEY === 'DEMO_KEY') {
	console.error('Brak FDC_API_KEY w .env');
	process.exit(1);
}

const force = process.argv.includes('--force');
const db = new DatabaseSync(process.env.FITDRIFT_DB ?? join(__dirname, '../data/fitdrift.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 10000;');
db.exec(`
CREATE TABLE IF NOT EXISTS food_portions (
  fdc_id INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  amount REAL,
  label_en TEXT NOT NULL,
  label_pl TEXT,
  grams REAL NOT NULL,
  PRIMARY KEY (fdc_id, seq)
);
-- znacznik "pobrano" także dla produktów bez porcji, żeby nie odpytywać ich ponownie
CREATE TABLE IF NOT EXISTS food_portions_fetched (fdc_id INTEGER PRIMARY KEY);`);
if (force) db.exec('DELETE FROM food_portions; DELETE FROM food_portions_fetched;');

const ids = db
	.prepare(
		'SELECT fdc_id FROM basic_foods WHERE fdc_id NOT IN (SELECT fdc_id FROM food_portions_fetched) ORDER BY fdc_id'
	)
	.all()
	.map((r) => r.fdc_id);
console.log(`Do pobrania: ${ids.length} produktów`);

const insert = db.prepare(
	'INSERT OR REPLACE INTO food_portions (fdc_id, seq, amount, label_en, grams) VALUES (?, ?, ?, ?, ?)'
);
const mark = db.prepare('INSERT OR IGNORE INTO food_portions_fetched (fdc_id) VALUES (?)');

function label(p) {
	const unit = p.measureUnit?.name && p.measureUnit.name !== 'undetermined' ? p.measureUnit.name : '';
	const parts = [unit, p.modifier, p.portionDescription].filter(
		(s) => s && s !== 'Quantity not specified'
	);
	return parts.join(' ').trim();
}

async function fetchBatch(batch) {
	for (let attempt = 1; ; attempt++) {
		const res = await fetch(`https://api.nal.usda.gov/fdc/v1/foods?api_key=${KEY}`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'User-Agent': 'FitDrift/0.1' },
			body: JSON.stringify({ fdcIds: batch, format: 'full' })
		});
		if (res.ok) return res.json();
		if (attempt >= 4 || (res.status !== 429 && res.status < 500)) {
			throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
		}
		await new Promise((r) => setTimeout(r, 2000 * attempt));
	}
}

let portions = 0;
for (let i = 0; i < ids.length; i += 20) {
	const batch = ids.slice(i, i + 20);
	const foods = await fetchBatch(batch);
	db.exec('BEGIN');
	for (const f of foods) {
		let seq = 0;
		for (const p of f.foodPortions ?? []) {
			const l = label(p);
			// "NLEA serving" to amerykańska porcja etykietowa — bez znaczenia przy ważeniu w domu
			if (!l || !p.gramWeight || /NLEA serving/i.test(l)) continue;
			insert.run(f.fdcId, seq++, p.amount ?? 1, l, p.gramWeight);
			portions++;
		}
	}
	for (const id of batch) mark.run(id);
	db.exec('COMMIT');
	if ((i / 20) % 25 === 0) console.log(`${Math.min(i + 20, ids.length)}/${ids.length} produktów, ${portions} porcji`);
}
console.log(`Gotowe: ${portions} porcji`);
