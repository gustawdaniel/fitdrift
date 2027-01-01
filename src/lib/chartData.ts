/** Dane wykresów liczone z wpisów. Czyste funkcje: serwer, testy i podgląd liczą tak samo. */
import { foodKey, toMeal, type EntryLike } from './meal';
import { NUTRIENTS, type NutrientKey } from './nutrients';

export type ChartRow = EntryLike & Partial<Record<NutrientKey, number | null>>;
/** Energia z białka, węglowodanów i tłuszczu oraz reszta (alkohol, błonnik, brak makro). Razem zawsze tyle, co kcal. */
export interface Energy {
	protein: number;
	carbs: number;
	fat: number;
	rest: number;
}
export interface ClockMeal extends Energy {
	date: string;
	/** minuty od północy */
	at: number;
	name: string;
	kcal: number;
}
export interface FoodSum extends Energy {
	name: string;
	kcal: number;
	times: number;
	/** ile różnych produktów zebrano w „reszcie” */
	others?: number;
}
export interface NutrientMean {
	key: NutrientKey;
	label: string;
	unit: string;
	ref: number;
	limit: boolean;
	/** średnio na dzień, tylko z wpisów, które mają tę wartość; null = żaden jej nie ma */
	mean: number | null;
	/** jaka część zjedzonych kcal ma tę wartość (0–1) */
	known: number;
}
export interface ChartDetails {
	meals: ClockMeal[];
	foods: FoodSum[];
	nutrients: NutrientMean[];
}

/** Podział kcal na makro w proporcji 4/4/9. Gdy makro daje więcej niż kcal, zmniejszamy je do kcal. */
export function energyOf(kcal: number, protein: number, carbs: number, fat: number): Energy {
	const [p, c, f] = [protein * 4, carbs * 4, fat * 9];
	const k = p + c + f > kcal ? kcal / (p + c + f) : 1;
	return { protein: p * k, carbs: c * k, fat: f * k, rest: Math.max(0, kcal - (p + c + f) * k) };
}

const TOP_FOODS = 7;

export function chartDetails(rows: ChartRow[], today: string): ChartDetails {
	const meals: ClockMeal[] = [];
	const foods = new Map<string, FoodSum>();
	for (const r of rows) {
		const kcal = r.calories ?? 0;
		if (kcal <= 0) continue;
		const time = /^(\d{2}):(\d{2})/.exec(r.eaten_time ?? '');
		if (time) meals.push({ date: r.date, at: Number(time[1]) * 60 + Number(time[2]), name: r.name, kcal, ...energyOf(kcal, r.protein ?? 0, r.carbs ?? 0, r.fat ?? 0) });
		for (const it of toMeal(r).items) {
			if (it.calories <= 0) continue;
			const key = foodKey(it.name) || it.name;
			const sum = foods.get(key) ?? { name: it.name, kcal: 0, times: 0, protein: 0, carbs: 0, fat: 0, rest: 0 };
			const e = energyOf(it.calories, it.protein_g, it.carbs_g, it.fat_g);
			sum.kcal += it.calories;
			sum.times++;
			for (const k of ['protein', 'carbs', 'fat', 'rest'] as const) sum[k] += e[k];
			foods.set(key, sum);
		}
	}
	const sorted = [...foods.values()].sort((a, b) => b.kcal - a.kcal);
	const top = sorted.slice(0, TOP_FOODS);
	const tail = sorted.slice(TOP_FOODS);
	if (tail.length) {
		const rest = { name: '', kcal: 0, times: 0, protein: 0, carbs: 0, fat: 0, rest: 0, others: tail.length };
		for (const f of tail) for (const k of ['kcal', 'times', 'protein', 'carbs', 'fat', 'rest'] as const) rest[k] += f[k];
		top.push(rest);
	}

	// dziś jeszcze trwa, więc zaniżałoby średnią
	const closed = rows.filter((r) => r.date !== today);
	const days = new Set(closed.map((r) => r.date)).size;
	const all = closed.reduce((s, r) => s + (r.calories ?? 0), 0);
	const nutrients: NutrientMean[] = [];
	for (const n of NUTRIENTS) {
		if (n.ref == null || (n.group !== 'micro' && n.key !== 'fiber')) continue;
		const having = closed.filter((r) => r[n.key] != null);
		nutrients.push({
			key: n.key,
			label: n.short,
			unit: n.unit,
			ref: n.ref,
			limit: n.kind === 'max',
			mean: having.length ? having.reduce((s, r) => s + r[n.key]!, 0) / days : null,
			known: all > 0 ? having.reduce((s, r) => s + (r.calories ?? 0), 0) / all : 0
		});
	}
	return { meals, foods: top, nutrients };
}
