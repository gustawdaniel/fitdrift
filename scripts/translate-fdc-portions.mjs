#!/usr/bin/env node
/**
 * translate-fdc-portions.mjs — tłumaczy opisy porcji food_portions (EN->PL) przez Gemini.
 * Tłumaczy unikalne etykiety (wiele produktów ma np. "medium", "cup, sliced"), cale zamienia na cm.
 */
import { DatabaseSync } from 'node:sqlite';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
process.loadEnvFile(resolve(__dirname, '../.env'));
const KEY = process.env.GEMINI_API_KEY ?? '';
const MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
if (!KEY) {
	console.error('Brak GEMINI_API_KEY');
	process.exit(1);
}

const db = new DatabaseSync(process.env.FITDRIFT_DB ?? join(__dirname, '../data/fitdrift.db'));
db.exec('PRAGMA busy_timeout = 10000;');
const labels = db
	.prepare('SELECT DISTINCT label_en FROM food_portions WHERE label_pl IS NULL ORDER BY label_en')
	.all()
	.map((r) => r.label_en);
console.log(`Do przetłumaczenia: ${labels.length} unikalnych etykiet (model ${MODEL})`);

const PROMPT = `Przetłumacz opisy porcji jedzenia z bazy USDA na krótki, naturalny polski. Opis dotyczy JEDNEJ porcji (liczba jest osobno).
Zasady:
- wielkość sztuki jako "sztuka": "medium" → "średnia sztuka", "large" → "duża sztuka", "small" → "mała sztuka", "extra large" → "bardzo duża sztuka", "jumbo" → "olbrzymia sztuka"
- cale zamieniaj na cm (1" = 2,54 cm, zaokrąglij do 0,5 cm), "dia" → "śr.", długość "long" → "dł."
- miary: cup → szklanka, tbsp → łyżka, tsp → łyżeczka, oz → uncja (28 g), fl oz → uncja płynu, slice → plaster, piece → kawałek, serving → porcja, package → opakowanie, container → pojemnik, stalk → łodyga, clove → ząbek, leaf → liść
- przykłady: 'medium (3" dia)' → 'średnia sztuka (śr. 7,5 cm)'; 'cup slices' → 'szklanka plasterków'; 'cup, mashed' → 'szklanka, rozgniecione'; 'small (6" to 6-7/8" long)' → 'mała sztuka (dł. 15–17,5 cm)'
Zwróć tablicę tłumaczeń w dokładnie tej samej kolejności i liczbie.`;

const SCHEMA = { type: 'ARRAY', items: { type: 'STRING' } };
const update = db.prepare('UPDATE food_portions SET label_pl = ? WHERE label_en = ?');

async function translateBatch(items) {
	const text = `${PROMPT}\n\n${items.map((n, i) => `${i + 1}. ${n}`).join('\n')}`;
	const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${KEY}`;
	for (let attempt = 1; attempt <= 4; attempt++) {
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
			try {
				const arr = JSON.parse(d?.candidates?.[0]?.content?.parts?.[0]?.text);
				if (Array.isArray(arr) && arr.length === items.length) return arr;
				console.log(`  zła liczba tłumaczeń (${arr?.length}/${items.length}) — ponawiam`);
			} catch {
				console.log('  odpowiedź nie jest JSON — ponawiam');
			}
		} else if (res.status === 429 || res.status >= 500) {
			await new Promise((r) => setTimeout(r, 2000 * attempt));
		} else {
			throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
		}
	}
	throw new Error('Nie udało się po 4 próbach');
}

const BATCH = 100;
for (let i = 0; i < labels.length; i += BATCH) {
	const chunk = labels.slice(i, i + BATCH);
	const arr = await translateBatch(chunk);
	db.exec('BEGIN');
	chunk.forEach((en, j) => {
		const pl = typeof arr[j] === 'string' ? arr[j].trim() : '';
		if (pl) update.run(pl, en);
	});
	db.exec('COMMIT');
	console.log(`  ${Math.min(i + BATCH, labels.length)}/${labels.length}`);
}
const left = db.prepare('SELECT COUNT(*) c FROM food_portions WHERE label_pl IS NULL').get().c;
console.log(`Gotowe. Bez tłumaczenia: ${left}`);
db.close();
