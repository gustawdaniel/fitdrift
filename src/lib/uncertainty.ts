/**
 * O ile kcal może się mylić zapis: typowy błąd, nie najgorszy przypadek.
 * Przy szacunku AI zapisujemy go w składniku (`error`), bo tylko wtedy wiadomo, czy było zdjęcie, opis czy waga.
 * Źródła liczb: docs/meal-corrections-and-rhoe-theme.md („Needle”).
 */
import { knownError, parseMeta, toMeal, type MealItem } from './meal';
import type { FoodLog } from './types';

/** Gdy ilość jest zgadnięta: według tego, jak pewny był model. Ze zdjęcia trudniej ocenić porcję i to, czego nie widać. */
const GUESSED = {
	photo: { high: 0.15, medium: 0.25, low: 0.4 },
	text: { high: 0.15, medium: 0.2, low: 0.35 }
} as const;

export const estimateError = (from: 'photo' | 'text', confidence: 'high' | 'medium' | 'low' = 'medium', weighed = false) => (weighed ? knownError('ai') : GUESSED[from][confidence]);

/** Starsze wpisy nie mają `error`, więc wynika ze źródła. */
export const itemError = (it: MealItem, photo: boolean) => it.calories * (it.error ?? (it.source === 'ai' || it.source === 'unknown' ? estimateError(photo ? 'photo' : 'text', it.confidence) : knownError(it.source)));

/** W jednym posiłku błędy się dodają, bo składniki dzielą ten sam szacunek porcji. */
export function mealError(e: FoodLog) {
	const photo = parseMeta(e.meta).source === 'photo';
	return toMeal(e).items.reduce((s, it) => s + itemError(it, photo), 0);
}

/** Różne posiłki mylą się niezależnie, więc ich błędy częściowo się znoszą. */
export const energyError = (entries: FoodLog[]) => Math.hypot(...entries.map(mealError));
