#!/usr/bin/env node
/**
 * backfill-nutrients.mjs — uzupełnia składniki szczegółowe (cukry, błonnik, kwasy tłuszczowe, minerały,
 * witaminy) we wpisach, które ich nie mają, szacunkiem Gemini. Kcal i makro wpisu zostają bez zmian —
 * idą do promptu jako fakty, a wynik jest przycinany, żeby cukry + błonnik ≤ węglowodany i suma
 * kwasów tłuszczowych ≤ tłuszcz. Wpis dostaje meta.nutrients_estimated = true.
 *
 * Użycie: node scripts/backfill-nutrients.mjs [--date RRRR-MM-DD] [--db ścieżka] [--dry-run]
 *         (domyślnie dziś w Europe/Warsaw, wszyscy użytkownicy)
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
const KEY = process.env.GEMINI_API_KEY ?? '';
const MODEL = process.env.GEMINI_MODEL ?? 'gemini-2.5-flash';
if (!KEY) {
	console.error('Brak GEMINI_API_KEY w .env');
	process.exit(1);
}

const arg = (name) => {
	const i = process.argv.indexOf(name);
	return i > 0 ? process.argv[i + 1] : undefined;
};
const DATE = arg('--date') ?? new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw' }).format(new Date());
const DB_PATH = arg('--db') ?? process.env.FITDRIFT_DB ?? join(__dirname, '../data/fitdrift.db');
const DRY = process.argv.includes('--dry-run');

// zgodnie z NUTRIENTS w src/lib/nutrients.ts
const FIELDS = {
	sugars: 'cukry proste (g)', fiber: 'błonnik (g)', sat_fat: 'kwasy tłuszczowe nasycone (g)',
	mono_fat: 'jednonienasycone (g)', poly_fat: 'wielonienasycone (g)', sodium: 'sód (mg)',
	potassium: 'potas (mg)', calcium: 'wapń (mg)', magnesium: 'magnez (mg)', iron: 'żelazo (mg)',
	zinc: 'cynk (mg)', vit_c: 'witamina C (mg)', vit_d: 'witamina D (µg)', vit_b12: 'witamina B12 (µg)'
};
const KEYS = Object.keys(FIELDS);

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA busy_timeout = 10000;');
// wpisy bez żadnego składnika szczegółowego
const rows = db
	.prepare(
		`SELECT id, user_id, name, quantity, units, calories, protein, carbs, fat, meta FROM food_logs
     WHERE date = ? AND deleted = 0 AND ${KEYS.map((k) => `${k} IS NULL`).join(' AND ')} ORDER BY id`
	)
	.all(DATE);
console.log(`${DATE}: ${rows.length} wpisów bez danych szczegółowych${DRY ? ' (dry run)' : ''}`);

async function estimate(r) {
	let meta = {};
	try { meta = r.meta ? JSON.parse(r.meta) : {}; } catch { /* zostaje puste */ }
	const items = Array.isArray(meta.items) && meta.items.length
		? `\nSkładniki: ${meta.items.map((i) => `${i.name} ${i.grams} g`).join('; ')}`
		: '';
	const prompt = `Posiłek: ${r.name}, ${r.quantity ?? '?'} ${r.units ?? 'g'}.${items}
Znane wartości dla całej porcji: ${r.calories ?? '?'} kcal, białko ${r.protein ?? '?'} g, węglowodany ${r.carbs ?? '?'} g, tłuszcz ${r.fat ?? '?'} g.
Oszacuj dla CAŁEJ porcji, zgodnie z tymi wartościami i typowymi danymi z tabel składu żywności: ${Object.values(FIELDS).join(', ')}.
Cukry + błonnik nie mogą przekroczyć węglowodanów, a suma kwasów tłuszczowych — tłuszczu. Sól z przypraw i smażenia licz do sodu.`;
	const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${KEY}`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({
			contents: [{ parts: [{ text: prompt }] }],
			generationConfig: {
				responseMimeType: 'application/json',
				responseSchema: {
					type: 'OBJECT',
					properties: Object.fromEntries(KEYS.map((k) => [k, { type: 'NUMBER', description: FIELDS[k] }])),
					required: KEYS
				}
			}
		}),
		signal: AbortSignal.timeout(45_000)
	});
	if (!res.ok) throw new Error(`Gemini HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
	const data = await res.json();
	const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text;
	if (!raw) throw new Error('Gemini: pusta odpowiedź');
	const p = JSON.parse(raw);
	const n = {};
	for (const k of KEYS) if (typeof p[k] === 'number' && Number.isFinite(p[k]) && p[k] >= 0) n[k] = p[k];

	// spójność z makro wpisu: przytnij proporcjonalnie części większe od całości
	const clamp = (keys, total) => {
		if (total == null) return;
		const sum = keys.reduce((s, k) => s + (n[k] ?? 0), 0);
		if (sum > total && sum > 0) for (const k of keys) if (n[k] != null) n[k] *= total / sum;
	};
	clamp(['sugars', 'fiber'], r.carbs);
	clamp(['sat_fat', 'mono_fat', 'poly_fat'], r.fat);
	const round = (k, v) => (k.startsWith('vit_d') || k.startsWith('vit_b12') ? Math.round(v * 100) / 100 : v >= 10 ? Math.round(v) : Math.round(v * 10) / 10);
	for (const k of Object.keys(n)) n[k] = round(k, n[k]);
	return { n, meta };
}

const update = db.prepare(
	`UPDATE food_logs SET ${KEYS.map((k) => `${k} = COALESCE(${k}, ?)`).join(', ')}, meta = ? WHERE id = ?`
);
let done = 0;
for (const r of rows) {
	try {
		const { n, meta } = await estimate(r);
		console.log(`  #${r.id} ${r.name.slice(0, 40)}: cukry ${n.sugars} g, błonnik ${n.fiber} g, nasycone ${n.sat_fat} g, sód ${n.sodium} mg`);
		if (!DRY) {
			update.run(...KEYS.map((k) => n[k] ?? null), JSON.stringify({ ...meta, nutrients_estimated: true }), r.id);
			done++;
		}
	} catch (err) {
		console.error(`  #${r.id} ${r.name}: ${err.message}`);
	}
}
console.log(`Zaktualizowano ${done} wpisów.`);
db.close();
