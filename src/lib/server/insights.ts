/**
 * Insighty liczone z `food_logs` (M5.2 top produkty, M5.3 bilans mikro).
 *
 * Jedna zasada dla obu: **mianownikiem jest to, co naprawdę zjedzone i zapisane**.
 * - top produkty: suma wkładu danego produktu w oknie / suma wkładu wszystkich wpisów,
 * - bilans mikro: średnia liczona tylko po dniach, w których ten składnik był w ogóle
 *   zapisany (`days_with_data`) — inaczej dni sprzed importu mikroskładników zaniżałyby
 *   wynik do zera. `days_with_data` mówi wprost, na ilu dniach okna opiera się średnia
 *   (porównaj z `logged_days`), bo pojedynczy wpis bez mikroskładników zaniża sumę dnia.
 *
 * Progi (jawne, w odpowiedzi): `deficit_pct = 80` (poniżej = niedobór), `excess_pct = 100`
 * (powyżej limitu dla składników typu `max`). Nie są to normy medyczne — to punkt
 * odniesienia z `NUTRIENTS[].ref` (RWS / WHO / EFSA), ten sam, który pokazuje UI.
 */
import { NUTRIENTS, type NutrientKey } from '../nutrients';
import { addDays, db, localDate } from './db';
import { PATTERN_DAYS, weekdayPatterns } from './patterns';

export const DEFICIT_PCT = 80;
export const EXCESS_PCT = 100;

export interface ProductContribution {
	name: string;
	total: number;
	entries: number;
	days: number;
	per_day: number;
	share_pct: number;
}

export interface TopProducts {
	window: { from: string; to: string; days: number };
	logged_days: number;
	entries: number;
	metrics: Record<'kcal' | 'sugars' | 'sodium', { unit: string; total: number; top: ProductContribution[] }>;
}

interface Row {
	key: string;
	name: string;
	kcal: number | null;
	sugars: number | null;
	sodium: number | null;
	entries: number;
	days: number;
}

const r1 = (v: number) => Math.round(v * 10) / 10;

/** Co dołożyło najwięcej kcal, cukru i sodu w oknie `days` (domyślnie 30 dni). */
export function topProducts(userId: number, days = 30, limit = 10): TopProducts {
	const to = localDate();
	const from = addDays(to, -(days - 1));
	const rows = db()
		.prepare(
			`SELECT lower(trim(name)) AS key, max(trim(name)) AS name,
              SUM(calories) AS kcal, SUM(sugars) AS sugars, SUM(sodium) AS sodium,
              COUNT(*) AS entries, COUNT(DISTINCT date) AS days
       FROM food_logs
       WHERE user_id = ? AND deleted = 0 AND date BETWEEN ? AND ?
       GROUP BY lower(trim(name))`
		)
		.all(userId, from, to) as unknown as Row[];

	const logged = db()
		.prepare(
			`SELECT COUNT(DISTINCT date) AS days, COUNT(*) AS entries
       FROM food_logs WHERE user_id = ? AND deleted = 0 AND date BETWEEN ? AND ?`
		)
		.get(userId, from, to) as { days: number; entries: number };

	const metric = (field: 'kcal' | 'sugars' | 'sodium', unit: string) => {
		const total = rows.reduce((s, r) => s + (r[field] ?? 0), 0);
		const top = rows
			.map((r) => ({ name: r.name, total: r[field] ?? 0, entries: r.entries, days: r.days }))
			.filter((r) => r.total > 0)
			.sort((a, b) => b.total - a.total)
			.slice(0, limit)
			.map<ProductContribution>((r) => ({
				name: r.name,
				total: Math.round(r.total),
				entries: r.entries,
				days: r.days,
				per_day: logged.days ? r1(r.total / logged.days) : 0,
				share_pct: total > 0 ? r1((r.total / total) * 100) : 0
			}));
		return { unit, total: Math.round(total), top };
	};

	return {
		window: { from, to, days },
		logged_days: logged.days,
		entries: logged.entries,
		metrics: { kcal: metric('kcal', 'kcal'), sugars: metric('sugars', 'g'), sodium: metric('sodium', 'mg') }
	};
}

export interface NutrientBalance {
	key: NutrientKey;
	label: string;
	unit: string;
	ref: number;
	kind: 'min' | 'max' | 'rws';
	average: number;
	pct: number;
	days_with_data: number;
	status: 'deficit' | 'ok' | 'excess';
}

export interface MicroBalance {
	window: { from: string; to: string; days: number };
	logged_days: number;
	thresholds: { deficit_pct: number; excess_pct: number };
	nutrients: NutrientBalance[];
	deficits: NutrientKey[];
	excesses: NutrientKey[];
}

/** Średni % normy witamin i minerałów (i limitów: cukry, nasycone, sód) w oknie `days`. */
export function microBalance(userId: number, days = 30): MicroBalance {
	const to = localDate();
	const from = addDays(to, -(days - 1));
	const cols = NUTRIENTS.filter((n) => n.ref != null && n.kind != null).map((n) => n.key);
	const sums = cols
		.map((k) => `SUM(${k}) AS ${k}, COUNT(DISTINCT CASE WHEN ${k} IS NOT NULL THEN date END) AS ${k}_days`)
		.join(', ');
	const row = db()
		.prepare(
			`SELECT COUNT(DISTINCT date) AS logged_days, ${sums}
       FROM food_logs WHERE user_id = ? AND deleted = 0 AND date BETWEEN ? AND ?`
		)
		.get(userId, from, to) as unknown as Record<string, number | null>;

	const nutrients: NutrientBalance[] = [];
	for (const def of NUTRIENTS) {
		const ref = def.ref;
		const kind = def.kind;
		if (ref == null || kind == null) continue;
		const sum = (row[def.key] as number | null) ?? 0;
		const n = (row[`${def.key}_days`] as number | null) ?? 0;
		if (!n) continue;
		const average = r1(sum / n);
		const pct = r1((sum / n / ref) * 100);
		const status: NutrientBalance['status'] =
			kind === 'max' ? (pct > EXCESS_PCT ? 'excess' : 'ok') : pct < DEFICIT_PCT ? 'deficit' : 'ok';
		nutrients.push({ key: def.key, label: def.label, unit: def.unit, ref, kind, average, pct, days_with_data: n, status });
	}
	nutrients.sort((a, b) => a.pct - b.pct);

	return {
		window: { from, to, days },
		logged_days: row.logged_days ?? 0,
		thresholds: { deficit_pct: DEFICIT_PCT, excess_pct: EXCESS_PCT },
		nutrients,
		deficits: nutrients.filter((n) => n.status === 'deficit').map((n) => n.key),
		excesses: nutrients.filter((n) => n.status === 'excess').map((n) => n.key)
	};
}

/**
 * Wszystko, co serwuje `/api/insights` i narzędzie MCP `get_insights`.
 * Wzorce tygodnia (M5.4, patterns.ts) mają własne okno: co najmniej PATTERN_DAYS dni, dłuższe na życzenie.
 */
export function insights(userId: number, days = 30, limit = 10) {
	return {
		top_products: topProducts(userId, days, limit),
		micro_balance: microBalance(userId, days),
		weekday_patterns: weekdayPatterns(userId, Math.max(days, PATTERN_DAYS))
	};
}
