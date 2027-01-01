import type { Product } from '../meal';
import type { FoodEstimate, Per100, Portion } from '../types';

export interface SearchResult {
	food: FoodEstimate;
	per100: Per100 | null;
}
export type Found = Product & { portions: Portion[]; grams: number };

/** Wynik wyszukiwarki lub kodu → produkt, który można dodać albo wstawić zamiast składnika. */
export function toProduct({ food, per100 }: SearchResult): Found | null {
	if (!per100) return null;
	const off = food.ref?.source === 'off';
	return {
		name: food.name,
		brand: off ? (food.note?.replace(/^Marka: /, '') ?? null) : null,
		source: food.ref?.source ?? 'manual',
		ref: food.ref?.id ?? null,
		per100,
		portions: food.portions ?? [],
		grams: food.quantity ?? 100
	};
}
