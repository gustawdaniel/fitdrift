/**
 * Serwer MCP (Model Context Protocol) — agent AI użytkownika (Claude, Cursor…) może w jego imieniu
 * dodawać posiłki i czytać dane. Transport: Streamable HTTP w wariancie bezstanowym — każde
 * POST /mcp to jedno wywołanie JSON-RPC 2.0, odpowiedź jako application/json, bez SSE i sesji.
 */
import {
	dailySeries,
	db,
	deleteFoodLog,
	fitnessDay,
	fitnessPointsRange,
	fitnessPointTypes,
	fitnessRange,
	getSettings,
	insertFoodLog,
	isDate,
	localDate,
	localTime,
	rescaleFoodLog,
	setEatenTime,
	recordWeighIn,
	warsawInstant,
	setSetting,
	weightSeries,
	type Settings
} from './db';
import { basicFoodToResult, searchBasicFoods } from './fdc';
import { estimateFood } from './gemini';
import { QuotaError, takeAiQuota } from './aiQuota';
import { insights } from './insights';
import { canUndo, getEntry, MealConflict, MealNotFound, patchMeal, undoMeal } from './meals';
import { once, remembered } from './idempotency';
import { NoCorrectionError, readCorrection } from './corrections';
import { listPreferences } from './preferences';
import { entryState, MealPatchError, toMeal } from '../meal';
import { NUTRIENTS, pickNutrients, type Nutrients } from '../nutrients';
import { log } from './log';
import { searchProducts, toFood } from './off';
import type { TokenUser } from './tokens';

const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const SERVER_INFO = { name: 'fitdrift', title: 'FitDrift', version: '1.0.0' };
const INSTRUCTIONS = `FitDrift to dziennik żywienia i wagi użytkownika. Daty to RRRR-MM-DD, godziny GG:MM, strefa Europe/Warsaw.
Dodając posiłek podaj nazwę i — jeśli je znasz — kalorie i makro dla całej zjedzonej porcji. Bez kalorii aplikacja
oszacuje je sama z nazwy i ilości (AI). Jeśli użytkownik mówi, o której jadł, przekaż time. Przed odpowiedzią
o postępach użyj get_day lub get_summary (cele: limit kcal, minimum białka, limity węgli i tłuszczu), a o tym, co najbardziej dokłada kcal/cukru/sodu i jakich witamin brakuje i w które dni tygodnia je więcej — get_insights.`;
const READ_ONLY_INSTRUCTIONS = `FitDrift to dziennik żywienia i wagi użytkownika. Daty to RRRR-MM-DD, godziny GG:MM, strefa Europe/Warsaw.
Ten token pozwala tylko na odczyt: nie da się dodawać, zmieniać ani usuwać wpisów. Przed odpowiedzią o postępach użyj
get_day lub get_summary, a o składnikach i wzorcach tygodnia — get_insights.`;

const GOALS_INSTRUCTIONS = `FitDrift to dziennik żywienia i wagi użytkownika. Daty to RRRR-MM-DD, godziny GG:MM, strefa Europe/Warsaw.
Ten token pozwala czytać dziennik i ustawiać cele (set_goals), ale nie dodawać, zmieniać ani usuwać wpisów.
Cele zmieniaj tylko wtedy, gdy użytkownik sam zaakceptował konkretne liczby.`;

type Json = Record<string, unknown>;
class ToolError extends Error {}

/** Szacunek AI z dziennego limitu konta (aiQuota.ts); wyczerpany limit = błąd narzędzia dla agenta. */
function estimateWithQuota(uid: number, description: string) {
	try {
		takeAiQuota(uid);
	} catch (err) {
		if (err instanceof QuotaError) throw new ToolError(`${err.message} Możesz podać calories/protein_g/carbs_g/fat_g samodzielnie.`);
		throw err;
	}
	return estimateFood(description);
}

// ---- walidacja argumentów ----

function num(a: Json, key: string, opts: { min?: number; max?: number; required?: boolean } = {}): number | null {
	const v = a[key];
	if (v == null) {
		if (opts.required) throw new ToolError(`Brak pola ${key}.`);
		return null;
	}
	if (typeof v !== 'number' || !Number.isFinite(v)) throw new ToolError(`${key}: oczekiwano liczby.`);
	if ((opts.min != null && v < opts.min) || (opts.max != null && v > opts.max)) {
		throw new ToolError(`${key}: dozwolony zakres ${opts.min ?? '−∞'}–${opts.max ?? '∞'}.`);
	}
	return v;
}
function str(a: Json, key: string, required = false, max = 500): string | null {
	const v = a[key];
	if (v == null || v === '') {
		if (required) throw new ToolError(`Brak pola ${key}.`);
		return null;
	}
	if (typeof v !== 'string') throw new ToolError(`${key}: oczekiwano tekstu.`);
	const trimmed = v.trim();
	if (trimmed.length > max) throw new ToolError(`${key}: maksymalnie ${max} znaków.`);
	return trimmed;
}
function date(a: Json, key = 'date'): string {
	const v = str(a, key);
	if (v == null) return localDate();
	if (!isDate(v)) throw new ToolError(`${key}: format RRRR-MM-DD.`);
	if (v > localDate()) throw new ToolError(`${key}: data z przyszłości.`);
	return v;
}
function time(a: Json, key = 'time'): string | null | undefined {
	const v = str(a, key);
	if (v == null) return undefined;
	const m = v.match(/^(\d{1,2}):(\d{2})$/);
	if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) throw new ToolError(`${key}: format GG:MM.`);
	return `${m[1].padStart(2, '0')}:${m[2]}`;
}
const r1 = (v: number | null) => (v == null ? null : Math.round(v * 10) / 10);

// ---- odczyty ----

function goals(s: Settings) {
	return {
		kcal_max: s.budget_kcal,
		protein_min_g: s.protein_min_g,
		carbs_max_g: s.carbs_max_g,
		fat_max_g: s.fat_max_g,
		goal_weight_kg: s.goal_weight
	};
}

function day(uid: number, d: string) {
	const entries = db()
		.prepare(
			`SELECT id, eaten_time AS time, name, quantity, units, calories, protein, carbs, fat, ${NUTRIENTS.map((n) => n.key).join(', ')}
       FROM food_logs WHERE user_id = ? AND deleted = 0 AND date = ?
       ORDER BY COALESCE(eaten_time, '99'), id`
		)
		.all(uid, d) as unknown as {
		id: number;
		time: string | null;
		name: string;
		quantity: number | null;
		units: string | null;
		calories: number | null;
		protein: number | null;
		carbs: number | null;
		fat: number | null;
	}[];
	const t = { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 };
	// sumy składników szczegółowych + z ilu wpisów są dane (Lose It i stare wpisy często ich nie mają)
	const nutrients = Object.fromEntries(
		NUTRIENTS.map((n) => {
			const vals = entries.map((e) => (e as unknown as Record<string, number | null>)[n.key]).filter((v): v is number => v != null);
			return [n.key, { amount: vals.length ? Math.round(vals.reduce((x, v) => x + v, 0) * 10) / 10 : null, unit: n.unit, reference: n.ref, kind: n.kind, from_entries: vals.length }];
		})
	);
	for (const e of entries) {
		t.kcal += e.calories ?? 0;
		t.protein_g += e.protein ?? 0;
		t.carbs_g += e.carbs ?? 0;
		t.fat_g += e.fat ?? 0;
	}
	const s = getSettings(uid);
	const fit = fitnessDay(uid, d);
	const totals = { kcal: Math.round(t.kcal), protein_g: r1(t.protein_g), carbs_g: r1(t.carbs_g), fat_g: r1(t.fat_g) };
	return {
		date: d,
		entries: entries.map((e) => ({
			id: e.id,
			time: e.time,
			name: e.name,
			quantity: e.quantity,
			unit: e.units,
			kcal: e.calories == null ? null : Math.round(e.calories),
			protein_g: r1(e.protein),
			carbs_g: r1(e.carbs),
			fat_g: r1(e.fat)
		})),
		totals,
		nutrients,
		goals: goals(s),
		remaining: {
			kcal: s.budget_kcal - totals.kcal,
			protein_g: s.protein_min_g == null ? null : r1(s.protein_min_g - t.protein_g),
			carbs_g: s.carbs_max_g == null ? null : r1(s.carbs_max_g - t.carbs_g),
			fat_g: s.fat_max_g == null ? null : r1(s.fat_max_g - t.fat_g)
		},
		weight_kg: weightSeries(uid).find((w) => w.date === d)?.weight ?? null,
		...(fit.metrics || fit.sessions.length ? { fitness: fit } : {})
	};
}

function describeMeal(uid: number, id: number) {
	const e = getEntry(uid, id);
	return {
		id,
		name: e.name,
		date: e.date,
		time: e.eaten_time,
		state: entryState(e),
		totals: { kcal: e.calories, protein_g: e.protein, carbs_g: e.carbs, fat_g: e.fat },
		items: toMeal(e).items.map((it) => ({ id: it.id, name: it.name, brand: it.brand, grams: it.grams || null, kcal: it.calories, protein_g: it.protein_g, carbs_g: it.carbs_g, fat_g: it.fat_g, source: it.source, verified: !!it.verified })),
		can_undo: canUndo(uid, e),
		remembered: listPreferences(uid).map((p) => ({ id: p.id, name: p.phrase, product: p.product.name }))
	};
}

/** Błędy poprawek są dla agenta czytelnym komunikatem, nie awarią serwera. */
function mealErrors<T>(f: () => T): T {
	try {
		return f();
	} catch (err) {
		if (err instanceof MealConflict || err instanceof MealNotFound || err instanceof MealPatchError || err instanceof NoCorrectionError) throw new ToolError(err.message);
		throw err;
	}
}

// ---- narzędzia ----

interface Tool {
	name: string;
	title: string;
	description: string;
	inputSchema: Json;
	annotations?: Json;
	/** Zużywa dzienny limit analiz AI — niedostępne dla tokenu tylko do odczytu. */
	usesAi?: boolean;
	run: (uid: number, a: Json) => Promise<unknown> | unknown;
}

const DATE = { type: 'string', description: 'RRRR-MM-DD; domyślnie dziś (Europe/Warsaw)', pattern: '^\\d{4}-\\d{2}-\\d{2}$' };
const TIME = { type: 'string', description: 'GG:MM — godzina posiłku', pattern: '^\\d{1,2}:\\d{2}$' };

const TOOLS: Tool[] = [
	{
		name: 'add_meal',
		title: 'Dodaj posiłek',
		description:
			'Zapisuje zjedzony posiłek w dzienniku. Wartości odżywcze dotyczą całej porcji. Gdy nie podasz calories, aplikacja oszacuje kalorie i makro z nazwy i ilości (AI). Zwraca wpis i stan dnia po dodaniu.',
		inputSchema: {
			type: 'object',
			properties: {
				name: { type: 'string', description: 'Co zjedzono, np. "Kolba kukurydzy gotowana z masłem"' },
				quantity: { type: 'number', description: 'Ilość, np. 250 (g) albo 1 (sztuka)' },
				unit: { type: 'string', description: 'Jednostka ilości, domyślnie "g", np. "sztuka", "ml"' },
				calories: { type: 'number', description: 'kcal całej porcji' },
				protein_g: { type: 'number' },
				carbs_g: { type: 'number' },
				fat_g: { type: 'number' },
				nutrients: {
					type: 'object',
					description: 'Opcjonalnie składniki szczegółowe całej porcji',
					properties: Object.fromEntries(NUTRIENTS.map((n) => [n.key, { type: 'number', description: `${n.label} (${n.unit})` }]))
				},
				date: DATE,
				time: TIME,
				request_id: { type: 'string', description: 'Opcjonalny unikalny klucz. Ponowienie z tym samym kluczem nie doda posiłku drugi raz.' }
			},
			required: ['name']
		},
		async run(uid, a) {
			const requestId = str(a, 'request_id', false, 80);
			const key = requestId ? `mcp-${requestId}` : null;
			const repeated = remembered<{ added: Json; date: string }>(uid, key);
			if (repeated) return { added: repeated.added, day: day(uid, repeated.date) };
			const name = str(a, 'name', true, 300)!;
			let quantity = num(a, 'quantity', { min: 0.01, max: 10000 });
			let unit = str(a, 'unit', false, 40) ?? 'g';
			const d = date(a);
			const t = time(a);
			let calories = num(a, 'calories', { min: 0, max: 10000 });
			let protein = num(a, 'protein_g', { min: 0, max: 1000 });
			let carbs = num(a, 'carbs_g', { min: 0, max: 2000 });
			let fat = num(a, 'fat_g', { min: 0, max: 1000 });
			let nutrients: Nutrients = pickNutrients(a.nutrients);
			let estimated = false;
			let note: string | null = null;
			if (calories == null) {
				const est = await estimateWithQuota(uid, quantity != null ? `${name}, ${quantity} ${unit}` : name);
				calories = est.calories;
				protein ??= est.protein_g;
				carbs ??= est.carbs_g;
				fat ??= est.fat_g;
				note = est.note;
				nutrients = { ...est.nutrients, ...nutrients };
				estimated = true;
				// ilość z szacunku — bez niej wpisu nie da się później przeskalować
				if (quantity == null && est.quantity) {
					quantity = est.quantity;
					unit = est.unit || 'g';
				}
			}
			const added = once(uid, key, () => {
				const { id } = insertFoodLog(
				uid,
				{
					name,
					meal: null,
					quantity,
					units: unit,
					calories,
					protein,
					fat,
					carbs,
					meta: { source: 'mcp', note, confidence: estimated ? 'medium' : undefined },
					nutrients,
					eaten_time: t === undefined ? (d === localDate() ? localTime() : null) : t
				},
				d
			);
				return { added: { id, name, date: d, quantity, unit, kcal: calories, protein_g: protein, carbs_g: carbs, fat_g: fat, estimated }, date: d };
			}).added;
			return { added, day: day(uid, d) };
		}
	},
	{
		name: 'estimate_meal',
		title: 'Oszacuj posiłek',
		description: 'Szacuje kalorie i makro posiłku z opisu (AI), bez zapisywania. Przydatne, by pokazać użytkownikowi wartości przed dodaniem.',
		inputSchema: {
			type: 'object',
			properties: { description: { type: 'string', description: 'Opis posiłku z ilościami, np. "2 jajka sadzone i kromka chleba"' } },
			required: ['description']
		},
		annotations: { readOnlyHint: true },
		usesAi: true,
		async run(uid, a) {
			const e = await estimateWithQuota(uid, str(a, 'description', true, 1000)!);
			return { name: e.name, quantity: e.quantity, unit: e.unit, kcal: e.calories, protein_g: e.protein_g, carbs_g: e.carbs_g, fat_g: e.fat_g, nutrients: e.nutrients, items: e.items, confidence: e.confidence, note: e.note };
		}
	},
	{
		name: 'search_food',
		title: 'Szukaj produktu',
		description: 'Wyszukuje produkt w bazie (USDA + Open Food Facts) i zwraca wartości na 100 g oraz typowe porcje.',
		inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
		annotations: { readOnlyHint: true },
		async run(_uid, a) {
			const q = str(a, 'query', true, 200)!;
			if (q.length < 2) throw new ToolError('query: min. 2 znaki.');
			const basic = searchBasicFoods(q, 6).map(basicFoodToResult);
			const off = await searchProducts(q, 6).then((r) => r.map((p) => toFood(p)), () => []);
			return [...basic, ...off].map((r) => ({ name: r.food.name, brand: r.food.note, per_100g: r.per100, portions: r.food.portions }));
		}
	},
	{
		name: 'get_day',
		title: 'Dzień',
		description: 'Wpisy z danego dnia (z id, godziną i makro), sumy, cele użytkownika i ile zostało do celów.',
		inputSchema: { type: 'object', properties: { date: DATE } },
		annotations: { readOnlyHint: true },
		run: (uid, a) => day(uid, date(a))
	},
	{
		name: 'get_summary',
		title: 'Podsumowanie okresu',
		description: 'Sumy dzienne kalorii i makro z ostatnich N dni, średnie i liczba dni w celach (liczone dni z wpisami).',
		inputSchema: { type: 'object', properties: { days: { type: 'integer', minimum: 1, maximum: 365, default: 7 } } },
		annotations: { readOnlyHint: true },
		run(uid, a) {
			const n = num(a, 'days', { min: 1, max: 365 }) ?? 7;
			const s = getSettings(uid);
			const series = dailySeries(uid, localDate(), Math.round(n));
			const logged = series.filter((p) => p.entries > 0);
			const avg = (k: 'kcal' | 'protein' | 'carbs' | 'fat') =>
				logged.length ? r1(logged.reduce((x, p) => x + p[k], 0) / logged.length) : null;
			const count = (f: (p: (typeof series)[number]) => boolean) => logged.filter(f).length;
			return {
				days: series.map((p) => ({ date: p.date, kcal: p.kcal, protein_g: p.protein, carbs_g: p.carbs, fat_g: p.fat, entries: p.entries })),
				logged_days: logged.length,
				averages: { kcal: avg('kcal'), protein_g: avg('protein'), carbs_g: avg('carbs'), fat_g: avg('fat') },
				days_on_goal: {
					kcal: count((p) => p.kcal <= s.budget_kcal),
					protein: s.protein_min_g == null ? null : count((p) => p.protein >= s.protein_min_g!),
					carbs: s.carbs_max_g == null ? null : count((p) => p.carbs <= s.carbs_max_g!),
					fat: s.fat_max_g == null ? null : count((p) => p.fat <= s.fat_max_g!)
				},
				goals: goals(s)
			};
		}
	},
	{
		name: 'get_insights',
		title: 'Insighty: top produkty, bilans mikro i wzorce tygodnia',
		description:
			'Co dołożyło najwięcej kcal, cukru i sodu w oknie dni (top produkty z udziałem %) oraz średni % normy witamin/minerałów z podziałem na niedobory i przekroczenia. Liczone tylko z dni, w których składnik był zapisany. Do tego weekday_patterns: średnie kcal wg dnia tygodnia i pory dnia (co najmniej 90 dni) z gotowymi wnioskami w conclusions; pusta lista = brak wyraźnego wzorca albo za mało danych (enough_data); time_of_day.enough_data mówi, czy oceniano już także pory dnia (dni z godzinami od 2026-10-29), a conclusions o porach to najwyżej 3 najsilniejsze.',
		inputSchema: {
			type: 'object',
			properties: {
				days: { type: 'integer', minimum: 1, maximum: 365, default: 30 },
				limit: { type: 'integer', minimum: 1, maximum: 50, default: 10 }
			}
		},
		annotations: { readOnlyHint: true },
		run(uid, a) {
			const n = Math.round(num(a, 'days', { min: 1, max: 365 }) ?? 30);
			const limit = Math.round(num(a, 'limit', { min: 1, max: 50 }) ?? 10);
			return insights(uid, n, limit);
		}
	},
	{
		name: 'update_meal',
		title: 'Popraw wpis',
		description: 'Zmienia ilość wpisu (kalorie i makro przeliczają się proporcjonalnie) lub godzinę posiłku. id z get_day.',
		inputSchema: {
			type: 'object',
			properties: { id: { type: 'integer' }, quantity: { type: 'number', description: 'Nowa ilość w jednostce wpisu' }, time: TIME },
			required: ['id']
		},
		annotations: { idempotentHint: true },
		run(uid, a) {
			const id = num(a, 'id', { min: 1, required: true })!;
			const quantity = num(a, 'quantity', { min: 0.01, max: 10000 });
			const t = time(a);
			if (quantity == null && t === undefined) throw new ToolError('Podaj quantity lub time.');
			if (quantity != null && !rescaleFoodLog(uid, id, quantity)) throw new ToolError('Nie znaleziono wpisu albo nie ma ilości do przeliczenia.');
			if (t !== undefined && !setEatenTime(uid, id, t)) throw new ToolError('Nie znaleziono wpisu.');
			const row = db().prepare('SELECT date FROM food_logs WHERE id = ? AND user_id = ?').get(id, uid) as { date: string };
			return day(uid, row.date);
		}
	},
	{
		name: 'get_meal',
		title: 'Składniki posiłku',
		description: 'Składniki jednego wpisu (id, nazwa, gramy, kcal i makro, źródło danych, czy potwierdzone) oraz zapamiętane produkty użytkownika. Użyj przed correct_meal.',
		inputSchema: { type: 'object', properties: { id: { type: 'integer' } }, required: ['id'] },
		annotations: { readOnlyHint: true },
		run(uid, a) {
			return mealErrors(() => describeMeal(uid, num(a, 'id', { min: 1, required: true })!));
		}
	},
	{
		name: 'correct_meal',
		title: 'Popraw składniki',
		description:
			'Poprawia wybrane składniki wpisu; pozostałe zostają bez zmian, a sumy przeliczają się same. Podaj tylko to, co się zmienia. Id składników z get_meal. Ostatnią poprawkę cofa undo: true.',
		inputSchema: {
			type: 'object',
			properties: {
				id: { type: 'integer', description: 'id wpisu' },
				undo: { type: 'boolean', description: 'Cofnij ostatnią poprawkę tego wpisu' },
				request_id: { type: 'string', description: 'Opcjonalny unikalny klucz: ponowienie nie zastosuje poprawki drugi raz' },
				changes: {
					type: 'array',
					items: {
						type: 'object',
						properties: {
							action: { type: 'string', enum: ['quantity', 'replace', 'remove', 'add', 'scale_meal'] },
							item: { type: 'string', description: 'id składnika (quantity, replace, remove)' },
							grams: { type: 'number' },
							factor: { type: 'number', description: 'scale_meal: mnożnik całości' },
							name: { type: 'string', description: 'replace, add' },
							remembered: { type: 'integer', description: 'id zapamiętanego produktu zamiast name i wartości' },
							kcal_100g: { type: 'number' },
							protein_100g: { type: 'number' },
							fat_100g: { type: 'number' },
							carbs_100g: { type: 'number' }
						},
						required: ['action']
					}
				}
			},
			required: ['id']
		},
		run(uid, a) {
			const id = num(a, 'id', { min: 1, required: true })!;
			const requestId = str(a, 'request_id', false, 80);
			return mealErrors(() => {
				const diff = once(uid, requestId ? `mcp-${requestId}` : null, () => {
					if (a.undo === true) return undoMeal(uid, id).diff;
					const entry = getEntry(uid, id);
					return patchMeal(uid, id, readCorrection({ changes: a.changes }, toMeal(entry), listPreferences(uid)), { tag: entry.tag, actor: 'mcp' }).diff;
				});
				return { ...diff, meal: describeMeal(uid, id) };
			});
		}
	},
	{
		name: 'delete_meal',
		title: 'Usuń wpis',
		description: 'Usuwa wpis z dziennika. id z get_day. Potwierdź z użytkownikiem przed usunięciem.',
		inputSchema: { type: 'object', properties: { id: { type: 'integer' } }, required: ['id'] },
		annotations: { destructiveHint: true },
		run(uid, a) {
			const id = num(a, 'id', { min: 1, required: true })!;
			const row = db().prepare('SELECT date FROM food_logs WHERE id = ? AND user_id = ? AND deleted = 0').get(id, uid) as { date: string } | undefined;
			if (!row || !deleteFoodLog(uid, id)) throw new ToolError('Nie znaleziono wpisu.');
			return { deleted: id, day: day(uid, row.date) };
		}
	},
	{
		name: 'log_weight',
		title: 'Zapisz wagę',
		description: 'Zapisuje pomiar masy ciała (kg) z godziną. Każde wywołanie dodaje osobny pomiar; wartością dnia staje się ostatnio zapisany. Bez time: dziś = teraz, dzień wstecz = godzina nieznana.',
		inputSchema: { type: 'object', properties: { weight_kg: { type: 'number', minimum: 20, maximum: 400 }, date: DATE, time: { type: 'string', pattern: '^\\d{1,2}:\\d{2}$', description: 'GG:MM — godzina ważenia' } }, required: ['weight_kg'] },
		run(uid, a) {
			const w = num(a, 'weight_kg', { min: 20, max: 400, required: true })!;
			const d = date(a);
			const measuredAt = a.time == null ? null : typeof a.time === 'string' ? warsawInstant(d, a.time) : null;
			if (a.time != null && !measuredAt) throw new ToolError('Nieprawidłowa godzina (GG:MM).');
			const { measured_at } = recordWeighIn(uid, { date: d, weight: w, measuredAt, source: 'mcp' });
			return { date: d, measured_at, weight_kg: Math.round(w * 10) / 10, goal_weight_kg: getSettings(uid).goal_weight };
		}
	},
	{
		name: 'get_weight_history',
		title: 'Historia wagi',
		description: 'Pomiary masy ciała z ostatnich N dni i waga docelowa.',
		inputSchema: { type: 'object', properties: { days: { type: 'integer', minimum: 1, maximum: 3650, default: 90 } } },
		annotations: { readOnlyHint: true },
		run(uid, a) {
			const n = num(a, 'days', { min: 1, max: 3650 }) ?? 90;
			const from = new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
			return {
				weights: weightSeries(uid).filter((w) => w.date >= from).map((w) => ({ date: w.date, weight_kg: w.weight })),
				goal_weight_kg: getSettings(uid).goal_weight
			};
		}
	},
	{
		name: 'get_fitness_history',
		title: 'Aktywność i zdrowie (Google Fit)',
		description: 'Dzienne dane z Google Fit z ostatnich N dni (kroki, spalone kcal, dystans, minuty aktywności, punkty kardio, % tłuszczu, tętno, sen, SpO2, ciśnienie), sesje treningowe/snu oraz opcjonalnie surowe punkty pomiarowe (raw: true).',
		inputSchema: {
			type: 'object',
			properties: {
				days: { type: 'integer', minimum: 1, maximum: 365, default: 30 },
				raw: { type: 'boolean', description: 'Jeśli true, dołącza surowe pomiary (np. dokładne znaczniki czasu tętna, wagi, snu)' },
				data_type: { type: 'string', description: 'Opcjonalny filtr typu Google Fit dla raw, np. com.google.heart_rate.bpm' },
				limit: { type: 'integer', minimum: 1, maximum: 2000, default: 500 }
			}
		},
		annotations: { readOnlyHint: true },
		run(uid, a) {
			const n = Math.round(num(a, 'days', { min: 1, max: 365 }) ?? 30);
			const today = localDate();
			const from = new Date(Date.parse(`${today}T12:00:00Z`) - (n - 1) * 86_400_000).toISOString().slice(0, 10);
			const base = fitnessRange(uid, from, today);
			if (a.raw === true) {
				const dt = str(a, 'data_type', false, 120) ?? undefined;
				const limit = Math.round(num(a, 'limit', { min: 1, max: 2000 }) ?? 500);
				return { ...base, raw_types: fitnessPointTypes(uid), raw_points: fitnessPointsRange(uid, from, today, dt, limit) };
			}
			return base;
		}
	},
	{
		name: 'set_goals',
		title: 'Ustaw cele',
		description:
			'Ustawia dzienny limit kcal, minimum białka (g) oraz limity węglowodanów (g) i tłuszczu (g). Używaj tylko po wyraźnej zgodzie użytkownika na te liczby. Pominięte pole zostaje bez zmian. Zwraca poprzednie i nowe cele.',
		inputSchema: {
			type: 'object',
			properties: { kcal_max: { type: 'number', minimum: 800, maximum: 6000 }, protein_min_g: { type: 'number', minimum: 10, maximum: 400 }, carbs_max_g: { type: 'number', minimum: 10, maximum: 800 }, fat_max_g: { type: 'number', minimum: 5, maximum: 400 } }
		},
		annotations: { idempotentHint: true },
		run(uid, a) {
			// Wszystkie pola sprawdzone przed zapisem — błąd w jednym nie zmienia pozostałych. Zakresy jak w Ustawieniach.
			const kcal = num(a, 'kcal_max', { min: 800, max: 6000 });
			const protein = num(a, 'protein_min_g', { min: 10, max: 400 });
			const carbs = num(a, 'carbs_max_g', { min: 10, max: 800 });
			const fat = num(a, 'fat_max_g', { min: 5, max: 400 });
			if (kcal == null && protein == null && carbs == null && fat == null) throw new ToolError('Podaj kcal_max, protein_min_g, carbs_max_g lub fat_max_g.');
			const previous = goals(getSettings(uid));
			if (kcal != null) setSetting(uid, 'budget_kcal', r1(kcal));
			if (protein != null) setSetting(uid, 'protein_min_g', r1(protein));
			if (carbs != null) setSetting(uid, 'carbs_max_g', r1(carbs));
			if (fat != null) setSetting(uid, 'fat_max_g', r1(fat));
			return { previous, goals: goals(getSettings(uid)) };
		}
	}
];

/**
 * Token 'read' dostaje wyłącznie narzędzia jawnie oznaczone jako odczyt; nowe narzędzie bez readOnlyHint jest dla niego zablokowane.
 * Token 'goals' dostaje to samo i set_goals.
 */
const allowed = (tool: Tool, user: TokenUser) =>
	user.scope === 'full' || (tool.annotations?.readOnlyHint === true && !tool.usesAi) || (user.scope === 'goals' && tool.name === 'set_goals');

// ---- JSON-RPC ----

interface RpcRequest {
	jsonrpc: '2.0';
	id?: string | number | null;
	method: string;
	params?: Json;
}
const ok = (id: RpcRequest['id'], result: unknown) => ({ jsonrpc: '2.0', id, result });
const fail = (id: RpcRequest['id'], code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

/** Obsługuje jedną wiadomość; dla notyfikacji (bez id) zwraca null. */
export async function handleRpc(msg: unknown, user: TokenUser): Promise<object | null> {
	const req = msg as RpcRequest;
	if (!req || req.jsonrpc !== '2.0' || typeof req.method !== 'string') return fail(null, -32600, 'Invalid Request');
	const isNotification = req.id === undefined;
	if (isNotification) return null;

	switch (req.method) {
		case 'initialize': {
			const asked = String(req.params?.protocolVersion ?? '');
			return ok(req.id, {
				protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
				capabilities: { tools: { listChanged: false } },
				serverInfo: SERVER_INFO,
				instructions: { full: INSTRUCTIONS, read: READ_ONLY_INSTRUCTIONS, goals: GOALS_INSTRUCTIONS }[user.scope]
			});
		}
		case 'ping':
			return ok(req.id, {});
		case 'tools/list':
			return ok(req.id, {
				tools: TOOLS.filter((t) => allowed(t, user)).map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, annotations }))
			});
		case 'tools/call': {
			const name = req.params?.name;
			const tool = TOOLS.find((t) => t.name === name);
			if (!tool) return fail(req.id, -32602, `Nieznane narzędzie: ${String(name)}`);
			if (!allowed(tool, user)) {
				log('warn', 'mcp_tool_forbidden', { source: 'mcp', tool: tool.name, user_id: user.id });
				return ok(req.id, { content: [{ type: 'text', text: `Ten token ${user.scope === 'goals' ? 'pozwala tylko czytać i ustawiać cele' : 'jest tylko do odczytu'} — ${tool.name} wymaga tokenu z ${user.scope === 'read' && tool.name === 'set_goals' ? 'dostępem do celów lub pełnym' : 'pełnym dostępem'}.` }], isError: true });
			}
			const args = (req.params?.arguments ?? {}) as Json;
			const start = performance.now();
			try {
				const result = await tool.run(user.id, args);
				log('info', 'mcp_tool', { source: 'mcp', tool: tool.name, user_id: user.id, ms: Math.round(performance.now() - start) });
				return ok(req.id, {
					content: [{ type: 'text', text: JSON.stringify(result) }],
					structuredContent: Array.isArray(result) ? { results: result } : result
				});
			} catch (err) {
				const message = err instanceof Error ? err.message : String(err);
				log(err instanceof ToolError ? 'info' : 'error', 'mcp_tool_failed', { source: 'mcp', tool: tool.name, user_id: user.id, error: err });
				return ok(req.id, { content: [{ type: 'text', text: message }], isError: true });
			}
		}
		default:
			return fail(req.id, -32601, `Method not found: ${req.method}`);
	}
}
