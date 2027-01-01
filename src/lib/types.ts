import type { Nutrients } from './nutrients';

export interface FoodEstimate {
	name: string;
	quantity: number | null;
	unit: string;
	calories: number | null;
	protein_g: number | null;
	fat_g: number | null;
	carbs_g: number | null;
	note: string | null;
	/** Porcje w sztukach/miarach domowych, np. "średnia sztuka" = 182 g (tylko produkty z bazy). */
	portions?: Portion[];
	/** Składniki rozpoznane przez AI (zdjęcie / opis) — makro sumują się do całości. */
	items?: FoodItem[];
	confidence?: 'high' | 'medium' | 'low';
	/** składniki szczegółowe dla całej porcji (quantity) */
	nutrients?: Nutrients;
	/** skąd produkt: 'usda' (fdc_id) albo 'off' (kod kreskowy) */
	ref?: { source: 'usda' | 'off'; id: string };
}

export interface FoodItem {
	name: string;
	grams: number;
	calories: number;
	protein_g: number;
	fat_g: number;
	carbs_g: number;
	/** typowy błąd kcal jako ułamek */
	error?: number;
}

export interface Portion {
	label: string;
	grams: number;
	/** porcja liczona na sztuki (domyślna przy wyborze produktu) */
	piece?: boolean;
}

export interface FoodLog {
	id: number;
	date: string;
	name: string;
	meal: string | null;
	quantity: number | null;
	units: string | null;
	calories: number | null;
	protein: number | null;
	fat: number | null;
	carbs: number | null;
	sat_fat: number | null;
	sugars: number | null;
	fiber: number | null;
	sodium: number | null;
	mono_fat: number | null;
	poly_fat: number | null;
	potassium: number | null;
	calcium: number | null;
	magnesium: number | null;
	iron: number | null;
	zinc: number | null;
	vit_c: number | null;
	vit_d: number | null;
	vit_b12: number | null;
	/** JSON z FoodLogMeta (źródło, składniki z AI, porcja) */
	meta: string | null;
	/** Godzina posiłku HH:MM (Europe/Warsaw); null = nieznana */
	eaten_time: string | null;
}

export interface Per100 {
	kcal: number | null;
	protein: number | null;
	fat: number | null;
	carbs: number | null;
	/** składniki szczegółowe na 100 g */
	nutrients?: Nutrients;
}

export const MEALS = ['Breakfast', 'Lunch', 'Dinner', 'Snacks'] as const;
export type Meal = (typeof MEALS)[number];
