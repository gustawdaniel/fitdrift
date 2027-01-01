import { NUTRIENT_KEYS, NUTRIENTS, pickNutrients, type Nutrients } from '../nutrients';
import type { FoodEstimate, FoodItem } from '../types';
import { estimateError } from '../uncertainty';
import { env } from './env';
import { log } from './log';

const GEMINI_API_KEY = env.GEMINI_API_KEY ?? '';
/** Pierwszy przebieg (rozpoznanie + makro): 4-helium (MINIMAL) — najlepszy kompromis jakość/koszt/czas (~3 s, docs/benchmark-cost-quality.md). */
const GEMINI_MODEL = env.GEMINI_MODEL ?? 'gemini-4-helium';
/** Poziom rozumowania dla GEMINI_MODEL (np. MINIMAL, LOW, MEDIUM; puste lub DEFAULT = domyślny modelu). */
const GEMINI_THINKING_LEVEL = (env.GEMINI_THINKING_LEVEL ?? 'MINIMAL').trim();
/** Drugi przebieg (14 mikroskładników z gramatur) — 3.1-flash-lite bez thinking (~0,7 s, ~30× tańszy od 3.6-flash). */
const GEMINI_MICRO_MODEL = env.GEMINI_MICRO_MODEL ?? 'gemini-3.1-flash-lite';

const RULES = `Zasady:
- Rozbij posiłek na osobne składniki (np. ryż, kurczak, sos, surówka, pieczywo, napój) i dla każdego podaj gramaturę oraz kcal, białko, tłuszcz i węglowodany dla TEJ gramatury.
- Uwzględnij tłuszcz użyty do smażenia lub polania (olej, masło), sosy i dressingi — to najczęściej pomijane kalorie.
- Jeśli widać opakowanie lub etykietę z wartościami odżywczymi, użyj ich zamiast szacunku.
- Nazwy po polsku, krótkie (np. "Pierś z kurczaka, grillowana").
- nutrients: dla CAŁEGO posiłku podaj cukry proste, błonnik, kwasy tłuszczowe nasycone, jedno- i wielonienasycone (g), sód, potas, wapń, magnez, żelazo, cynk, witaminę C (mg) oraz witaminy D i B12 (µg) — typowe wartości z tabel składu żywności; sól ze smażenia i przypraw licz do sodu.
- weighed: true tylko wtedy, gdy ilość TEGO składnika podał użytkownik w g, ml albo w opakowaniach o znanej masie lub widać ją na wadze kuchennej. Sztuki, łyżki, „porcja” i Twój szacunek to false.
- confidence: "high" gdy składniki i porcje są jednoznaczne, "medium" przy typowym daniu z niepewną porcją, "low" gdy zdjęcie jest niewyraźne lub danie nie do rozpoznania.`;

const TEXT_PROMPT = `Oszacuj wartości odżywcze posiłku opisanego przez użytkownika. Gdy ilość nie jest podana, przyjmij typową porcję (np. 1 jabłko ≈ 180 g, 1 kromka chleba ≈ 35 g).\n${RULES}`;

const PHOTO_PROMPT = `Na zdjęciu jest posiłek. Rozpoznaj wszystko, co jest na talerzu/w naczyniu. Wielkość porcji oszacuj z kontekstu: średnica talerza ~26 cm, łyżka ~15 cm, widelec ~19 cm, szklanka ~250 ml; porównaj objętość jedzenia z tymi przedmiotami.\n${RULES}`;

const AUDIO_PROMPT = `Użytkownik mówi na nagraniu, co zjadł (po polsku lub angielsku). Oszacuj wartości odżywcze tego, co wymienił. Gdy ilość nie pada, przyjmij typową porcję. Nie dodawaj niczego, czego nie powiedział.\n${RULES}`;

const ITEM = {
	type: 'OBJECT',
	properties: {
		name: { type: 'STRING' },
		grams: { type: 'NUMBER' },
		calories: { type: 'NUMBER' },
		protein_g: { type: 'NUMBER' },
		fat_g: { type: 'NUMBER' },
		carbs_g: { type: 'NUMBER' },
		weighed: { type: 'BOOLEAN' }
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

/** Zdjęcie albo nagranie głosu (audio/wav). */
export interface FoodImage {
	data: string; // base64 bez prefiksu data:
	mimeType: string;
}

/**
 * Zdjęcie: 3.8-flash ma p50 ~35 s, p95 ~113 s (benchmark 40 dań — doc/projects/health/BENCHMARK-MODELE.md).
 * Analiza w tle może poczekać, więc timeout jest wysoki — użytkownik i tak nie czeka na odpowiedź.
 */
const TIMEOUT_MS = 120_000;
/** Ponawiamy tylko błędy przejściowe: 402 (brak środków) i 4xx nie mają sensu. */
const RETRY_STATUS = new Set([429, 500, 502, 503, 504]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface GeminiCandidate {
	content?: { parts?: { text?: string }[] };
	finishReason?: string;
}
interface GeminiResponse {
	candidates?: GeminiCandidate[];
	promptFeedback?: { blockReason?: string };
	usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
}

/** generateContent z timeoutem i jednym retry na błąd przejściowy (429/5xx/timeout). */
export async function postGemini(body: unknown, ctx: Record<string, unknown>, model = GEMINI_MODEL): Promise<GeminiResponse> {
	const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
	for (let attempt = 1; ; attempt++) {
		const start = performance.now();
		let res: Response | null = null;
		let netErr: unknown = null;
		try {
			res = await fetch(url, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI_API_KEY },
				body: JSON.stringify(body),
				signal: AbortSignal.timeout(TIMEOUT_MS)
			});
		} catch (err) {
			netErr = err;
		}
		const ms = Math.round(performance.now() - start);

		if (!res) {
			const timeout = netErr instanceof Error && netErr.name === 'TimeoutError';
			log('error', timeout ? 'gemini_timeout' : 'gemini_network_error', { ...ctx, ms, attempt, error: netErr });
			if (attempt < 2) {
				await sleep(2000);
				continue;
			}
			throw new Error(timeout ? `Gemini nie odpowiedział w ${TIMEOUT_MS / 1000} s` : 'Brak połączenia z Gemini');
		}

		if (!res.ok) {
			const detail = await res.text();
			log('error', 'gemini_http_error', { ...ctx, ms, attempt, status: res.status, detail: detail.slice(0, 1000) });
			if (res.status === 402) {
				throw new Error('Skończyły się środki na koncie Gemini — doładuj je w AI Studio (ai.studio/projects)');
			}
			if (RETRY_STATUS.has(res.status) && attempt < 2) {
				await sleep(2500);
				continue;
			}
			throw new Error(`Usługa AI zwróciła błąd (HTTP ${res.status}) — spróbuj ponownie za chwilę.`);
		}

		log('info', 'gemini_call_ok', { ...ctx, ms, attempt });
		return (await res.json()) as GeminiResponse;
	}
}

/** Gemini odpowiedział poprawnie, ale nie znalazł jedzenia — błąd użytkownika, nie serwera. */
export class NoFoodError extends Error {}

export async function estimateFood(text: string, image?: FoodImage): Promise<FoodEstimate> {
	if (!GEMINI_API_KEY) throw new Error('Brak GEMINI_API_KEY w .env');

	const isAudio = !!image?.mimeType.startsWith('audio/');
	const MEDIA_PROMPT = isAudio ? AUDIO_PROMPT : PHOTO_PROMPT;
	const parts: Array<Record<string, unknown>> = image
		? [
				{ inline_data: { mime_type: image.mimeType, data: image.data } },
				{ text: text ? `${MEDIA_PROMPT}\n\nDopisek użytkownika (ma pierwszeństwo): ${text}` : MEDIA_PROMPT }
			]
		: [{ text: `${TEXT_PROMPT}\n\nOpis: ${text}` }];
	const generationConfig: Record<string, unknown> = {
		responseMimeType: 'application/json',
		responseSchema: SCHEMA
	};
	if (GEMINI_THINKING_LEVEL && GEMINI_THINKING_LEVEL.toUpperCase() !== 'DEFAULT') {
		generationConfig.thinkingConfig = { thinkingLevel: GEMINI_THINKING_LEVEL };
	}
	const body = {
		contents: [{ parts }],
		generationConfig
	};

	const mode = isAudio ? 'voice' : image ? 'photo' : 'text';
	const ctx = {
		source: 'gemini',
		mode,
		model: GEMINI_MODEL,
		thinking_level: GEMINI_THINKING_LEVEL || undefined,
		image_kb: image ? Math.round((image.data.length * 3) / 4 / 1024) : undefined,
		mime: image?.mimeType,
		text_len: text.length
	};
	const start = performance.now();
	const ms = () => Math.round(performance.now() - start);

	const data = await postGemini(body, ctx);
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
	const confidence = p.confidence === 'high' || p.confidence === 'low' ? p.confidence : 'medium';
	// w samym opisie bez żadnej liczby nikt niczego nie zważył, cokolwiek twierdzi model
	const mayWeigh = !!image || /\d/.test(text);
	const items: FoodItem[] = (Array.isArray(p.items) ? p.items : [])
		.map((it: Record<string, unknown>) => ({
			name: typeof it.name === 'string' ? it.name : 'Składnik',
			grams: n(it.grams) ?? 0,
			calories: n(it.calories) ?? 0,
			protein_g: n(it.protein_g) ?? 0,
			fat_g: n(it.fat_g) ?? 0,
			carbs_g: n(it.carbs_g) ?? 0,
			error: estimateError(mode === 'photo' ? 'photo' : 'text', confidence, mayWeigh && it.weighed === true)
		}))
		.filter((it: FoodItem) => it.grams > 0 || it.calories > 0);

	if (items.length === 0) {
		log('warn', 'gemini_no_items', { ...ctx, ms: ms(), raw: raw.slice(0, 500) });
		throw new NoFoodError(isAudio ? 'Nie usłyszano nazwy jedzenia — nagraj jeszcze raz albo wpisz opis' : image ? 'Nie rozpoznano jedzenia na zdjęciu — spróbuj z bliska albo dopisz opis' : 'Nie udało się oszacować posiłku');
	}

	const sum = (k: keyof Omit<FoodItem, 'name' | 'error'>) => Math.round(items.reduce((s, it) => s + it[k], 0) * 10) / 10;
	const usage = data?.usageMetadata ?? {};
	log('info', 'gemini_ok', {
		...ctx,
		ms: ms(),
		items: items.length,
		confidence,
		tokens_in: usage.promptTokenCount,
		tokens_out: usage.candidatesTokenCount,
		tokens_thought: usage.thoughtsTokenCount ?? 0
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

/**
 * Drugi przebieg: mikroskładniki liczone z rozpoznanych gramatur (bez zdjęcia).
 * Benchmark pokazał, że wymuszanie `nutrients` w przebiegu ze zdjęciem kosztuje ~4 pkt proc.
 * dokładności kalorii, a ten sam model pytany osobno o skład daje najlepsze wyniki
 * (doc/projects/health/BENCHMARK-MODELE.md).
 */
const MICRO_SCHEMA = {
	type: 'OBJECT',
	properties: Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, { type: 'NUMBER' }])),
	required: [...NUTRIENT_KEYS]
};

const MICRO_RULES = NUTRIENTS.map((n) => `${n.label} (${n.unit})`).join(', ');

export async function estimateNutrients(items: FoodItem[]): Promise<Nutrients> {
	const desc = items.map((i) => `${i.name} — ${Math.round(i.grams)} g`).join('; ');
	const body = {
		contents: [
			{
				parts: [
					{
						text: `Użytkownik zważył posiłek. Na podstawie tabel składu żywności policz dla CAŁOŚCI podanych gramatur: ${MICRO_RULES}.
Sól ze smażenia i przypraw licz do sodu. Wartości muszą dotyczyć tych gramatur, nie 100 g.
Posiłek: ${desc}`
					}
				]
			}
		],
		generationConfig: { responseMimeType: 'application/json', responseSchema: MICRO_SCHEMA }
	};
	const start = performance.now();
	const data = await postGemini(
		body,
		{ source: 'gemini', mode: 'micro', model: GEMINI_MICRO_MODEL, items: items.length },
		GEMINI_MICRO_MODEL
	);
	const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text;
	if (!raw) throw new Error('Gemini: brak odpowiedzi (mikroskładniki)');
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		throw new Error('Gemini: mikroskładniki nie są JSON');
	}
	const nutrients = pickNutrients(parsed);
	if (Object.keys(nutrients).length === 0) throw new Error('Gemini: puste mikroskładniki');
	const usage = data?.usageMetadata ?? {};
	log('info', 'gemini_micro_ok', {
		source: 'gemini',
		mode: 'micro',
		model: GEMINI_MICRO_MODEL,
		items: items.length,
		ms: Math.round(performance.now() - start),
		tokens_in: usage.promptTokenCount,
		tokens_out: usage.candidatesTokenCount,
		tokens_thought: usage.thoughtsTokenCount ?? 0
	});
	return nutrients;
}

/** Dokłada mikroskładniki drugim przebiegiem. Błąd nie psuje posiłku — zostają wartości z modelu. */
export async function withNutrients(food: FoodEstimate): Promise<FoodEstimate> {
	if (!food.items?.length) return food;
	try {
		return { ...food, nutrients: await estimateNutrients(food.items) };
	} catch (err) {
		log('warn', 'gemini_micro_failed', {
			source: 'gemini',
			model: GEMINI_MICRO_MODEL,
			error: err instanceof Error ? err.message : String(err)
		});
		return food;
	}
}
