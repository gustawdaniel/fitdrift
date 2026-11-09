#!/usr/bin/env node
/**
 * translate-fdc.mjs — tłumaczy nazwy produktów basic_foods (EN->PL) przez Gemini,
 * zapisując jako alias (name_pl) do wyszukiwania w obu językach.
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
const MODEL = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
if (!KEY) {
	console.error('Brak GEMINI_API_KEY');
	process.exit(1);
}

const db = new DatabaseSync(join(__dirname, '../data/fitdrift.db'));
const rows = db
	.prepare('SELECT fdc_id, name_en FROM basic_foods WHERE name_pl IS NULL ORDER BY fdc_id')
	.all();
console.log(`Do przetłumaczenia: ${rows.length} nazw (model ${MODEL})`);

const SCHEMA = { type: 'ARRAY', items: { type: 'STRING' } };
const update = db.prepare('UPDATE basic_foods SET name_pl = ? WHERE fdc_id = ?');

async function translateBatch(names) {
	const prompt =
		'Przetłumacz poniższe nazwy produktów spożywczych z angielskiego na polski. Zwróć tablicę tłumaczeń w dokładnie tej samej kolejności.';
	const text = `${prompt}\n\n${names.map((n, i) => `${i + 1}. ${n}`).join('\n')}`;
	const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${KEY}`;

	for (let attempt = 0; attempt < 4; attempt++) {
		const res = await fetch(url, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				contents: [{ parts: [{ text }] }],
				generationConfig: { responseMimeType: 'application/json', responseSchema: SCHEMA }
			})
		});
		if (res.ok) {
			const d = await res.json();
			const raw = d?.candidates?.[0]?.content?.parts?.[0]?.text;
			const usage = d?.usageMetadata ?? {};
			try {
				const arr = JSON.parse(raw);
				if (Array.isArray(arr)) return { arr, usage };
			} catch {
				/* spadnij do retry */
			}
		} else if (res.status === 429) {
			const wait = 2000 * (attempt + 1);
			console.log(`  rate limit — czekam ${wait / 1000}s…`);
			await new Promise((r) => setTimeout(r, wait));
			continue;
		} else {
			throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
		}
	}
	throw new Error('Nie udało się po retrach');
}

const BATCH = 100;
let inTokens = 0;
let outTokens = 0;
let done = 0;

for (let i = 0; i < rows.length; i += BATCH) {
	const chunk = rows.slice(i, i + BATCH);
	const { arr, usage } = await translateBatch(chunk.map((r) => r.name_en));
	inTokens += usage.promptTokenCount ?? 0;
	outTokens += usage.candidatesTokenCount ?? 0;

	db.exec('BEGIN');
	for (let j = 0; j < chunk.length; j++) {
		const pl = arr[j];
		if (typeof pl === 'string' && pl.trim()) update.run(pl.trim(), chunk[j].fdc_id);
	}
	db.exec('COMMIT');

	done += chunk.length;
	console.log(`  ${done}/${rows.length} (tokens in:${inTokens} out:${outTokens})`);
}

const translated = db.prepare('SELECT COUNT(*) c FROM basic_foods WHERE name_pl IS NOT NULL').get().c;
console.log(`\nGotowe. Przetłumaczone: ${translated}/${rows.length}`);
console.log(`Tokens: in=${inTokens} out=${outTokens}`);
// przybliżony koszt (flash ~$0.30/M in, $2.50/M out)
const cost = (inTokens / 1e6) * 0.3 + (outTokens / 1e6) * 2.5;
console.log(`Przybliżony koszt: $${cost.toFixed(3)}`);
db.close();
