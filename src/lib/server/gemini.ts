import { NUTRIENTS, pickNutrients } from '../nutrients';
import type { FoodEstimate, FoodItem } from '../types';
import { env } from './env';
import { log } from './log';

const GEMINI_API_KEY = env.GEMINI_API_KEY ?? '';
const GEMINI_MODEL = env.GEMINI_MODEL ?? 'gemini-2.5-flash';

const RULES = `Zasady:
- Rozbij posiłek na osobne składniki (np. ryż, kurczak, sos, surówka, pieczywo, napój) i dla każdego podaj gramaturę oraz kcal, białko, tłuszcz i węglowodany dla TEJ gramatury.
- Uwzględnij tłuszcz użyty do smażenia lub polania (olej, masło), sosy i dressingi — to najczęściej pomijane kalorie.
- Jeśli widać opakowanie lub etykietę z wartościami odżywczymi, użyj ich zamiast szacunku.
- Nazwy po polsku, krótkie (np. "Pierś z kurczaka, grillowana").
- nutrients: dla CAŁEGO posiłku podaj cukry proste, błonnik, kwasy tłuszczowe nasycone, jedno- i wielonienasycone (g), sód, potas, wapń, magnez, żelazo, cynk, witaminę C (mg) oraz witaminy D i B12 (µg) — typowe wartości z tabel składu żywności; sól ze smażenia i przypraw licz do sodu.
- confidence: "high" gdy składniki i porcje są jednoznaczne, "medium" przy typowym daniu z niepewną porcją, "low" gdy zdjęcie jest niewyraźne lub danie nie do rozpoznania.`;

const TEXT_PROMPT = `Oszacuj wartości odżywcze posiłku opisanego przez użytkownika. Gdy ilość nie jest podana, przyjmij typową porcję (np. 1 jabłko ≈ 180 g, 1 kromka chleba ≈ 35 g).\n${RULES}`;

const PHOTO_PROMPT = `Na zdjęciu jest posiłek. Rozpoznaj wszystko, co jest na talerzu/w naczyniu. Wielkość porcji oszacuj z kontekstu: średnica talerza ~26 cm, łyżka ~15 cm, widelec ~19 cm, szklanka ~250 ml; porównaj objętość jedzenia z tymi przedmiotami.\n${RULES}`;

const ITEM = {
	type: 'OBJECT',
	properties: {
		name: { type: 'STRING' },
		grams: { type: 'NUMBER' },
		calories: { type: 'NUMBER' },
		protein_g: { type: 'NUMBER' },
		fat_g: { type: 'NUMBER' },
		carbs_g: { type: 'NUMBER' }
	},
	required: ['name', 'grams', 'calories', 'protein_g', 'fat_g', 'carbs_g']
};

const SCHEMA = {
	type: 'OBJECT',
	properties: {
		dish: { type: 'STRING', description: 'Krótka nazwa całego posiłku' },
		items: { type: 'ARRAY', items: ITEM },
		confidence: { type: 'STRING', enum: ['high', 'medium', 'low'] },
		nutrients: {
			type: 'OBJECT',
			description: 'Składniki szczegółowe całego posiłku',
			properties: Object.fromEntries(NUTRIENTS.map((n) => [n.key, { type: 'NUMBER', description: `${n.label} (${n.unit})` }]))
		},
		note: { type: 'STRING', description: 'Krótka uwaga, np. co było niepewne' }
	},
	required: ['dish', 'items', 'confidence']
};

export interface FoodImage {
	data: string; // base64 bez prefiksu data:
	mimeType: string;
}

const TIMEOUT_MS = 45_000;

/** Gemini odpowiedział poprawnie, ale nie znalazł jedzenia — błąd użytkownika, nie serwera. */
export class NoFoodError extends Error {}

export async function estimateFood(text: string, image?: FoodImage): Promise<FoodEstimate> {
	if (!GEMINI_API_KEY) throw new Error('Brak GEMINI_API_KEY w .env');

	const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`;
	const parts: Array<Record<string, unknown>> = image
		? [
				{ inline_data: { mime_type: image.mimeType, data: image.data } },
				{ text: text ? `${PHOTO_PROMPT}\n\nDopisek użytkownika (ma pierwszeństwo przed tym, co widać): ${text}` : PHOTO_PROMPT }
			]
		: [{ text: `${TEXT_PROMPT}\n\nOpis: ${text}` }];
	const body = {
		contents: [{ parts }],
		generationConfig: {
			responseMimeType: 'application/json',
			responseSchema: SCHEMA
		}
	};

	const mode = image ? 'photo' : 'text';
	const ctx = {
		source: 'gemini',
		mode,
		model: GEMINI_MODEL,
		image_kb: image ? Math.round((image.data.length * 3) / 4 / 1024) : undefined,
		mime: image?.mimeType,
		text_len: text.length
	};
	const start = performance.now();
	const ms = () => Math.round(performance.now() - start);

	let res: Response;
	try {
		res = await fetch(url, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(body),
			signal: AbortSignal.timeout(TIMEOUT_MS)
		});
	} catch (err) {
		const timeout = err instanceof Error && err.name === 'TimeoutError';
		log('error', timeout ? 'gemini_timeout' : 'gemini_network_error', { ...ctx, ms: ms(), error: err });
		throw new Error(timeout ? `Gemini nie odpowiedział w ${TIMEOUT_MS / 1000} s` : 'Brak połączenia z Gemini');
	}

	if (!res.ok) {
		const detail = await res.text();
		log('error', 'gemini_http_error', { ...ctx, ms: ms(), status: res.status, detail: detail.slice(0, 1000) });
		if (res.status === 402) {
			throw new Error('Skończyły się środki na koncie Gemini — doładuj je w AI Studio (ai.studio/projects)');
		}
		throw new Error(`Gemini HTTP ${res.status}: ${detail.slice(0, 300)}`);
	}

	const data = await res.json();
	const candidate = data?.candidates?.[0];
	const raw = candidate?.content?.parts?.[0]?.text;
	if (!raw) {
		log('error', 'gemini_empty_response', {
			...ctx,
			ms: ms(),
			finish: candidate?.finishReason,
			block: data?.promptFeedback?.blockReason
		});
		throw new Error(`Gemini: brak odpowiedzi (${candidate?.finishReason ?? data?.promptFeedback?.blockReason ?? 'nieznany powód'})`);
	}

	let p: Record<string, unknown>;
	try {
		p = JSON.parse(raw);
	} catch {
		log('error', 'gemini_bad_json', { ...ctx, ms: ms(), raw: raw.slice(0, 500) });
		throw new Error('Gemini: odpowiedź nie jest JSON');
	}

	const n = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
	const items: FoodItem[] = (Array.isArray(p.items) ? p.items : [])
		.map((it: Record<string, unknown>) => ({
			name: typeof it.name === 'string' ? it.name : 'Składnik',
			grams: n(it.grams) ?? 0,
			calories: n(it.calories) ?? 0,
			protein_g: n(it.protein_g) ?? 0,
			fat_g: n(it.fat_g) ?? 0,
			carbs_g: n(it.carbs_g) ?? 0
		}))
		.filter((it: FoodItem) => it.grams > 0 || it.calories > 0);

	if (items.length === 0) {
		log('warn', 'gemini_no_items', { ...ctx, ms: ms(), raw: raw.slice(0, 500) });
		throw new NoFoodError(image ? 'Nie rozpoznano jedzenia na zdjęciu — spróbuj z bliska albo dopisz opis' : 'Nie udało się oszacować posiłku');
	}

	const sum = (k: keyof Omit<FoodItem, 'name'>) => Math.round(items.reduce((s, it) => s + it[k], 0) * 10) / 10;
	const confidence = p.confidence === 'high' || p.confidence === 'low' ? p.confidence : 'medium';
	const usage = data?.usageMetadata ?? {};
	log('info', 'gemini_ok', {
		...ctx,
		ms: ms(),
		items: items.length,
		confidence,
		tokens_in: usage.promptTokenCount,
		tokens_out: usage.candidatesTokenCount
	});

	return {
		name: typeof p.dish === 'string' && p.dish ? p.dish : items.map((i) => i.name).join(', '),
		quantity: Math.round(sum('grams')),
		unit: 'g',
		calories: Math.round(sum('calories')),
		protein_g: sum('protein_g'),
		fat_g: sum('fat_g'),
		carbs_g: sum('carbs_g'),
		note: typeof p.note === 'string' && p.note ? p.note : null,
		items,
		confidence,
		nutrients: pickNutrients(p.nutrients)
	};
}
