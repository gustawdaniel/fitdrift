/** Wzorce „dzień tygodnia × pora dnia” (M5.4): kontrakt między serwerem a interfejsem. */

/** Pory dnia nie przechodzą przez północ, więc komórka zawsze należy do jednej daty z dziennika. */
export const DAY_PARTS = [
	{ key: 'night', label: 'Noc', hours: '0–5', from: 0, to: 5 },
	{ key: 'morning', label: 'Rano', hours: '5–11', from: 5, to: 11 },
	{ key: 'midday', label: 'Południe', hours: '11–15', from: 11, to: 15 },
	{ key: 'afternoon', label: 'Popołudnie', hours: '15–18', from: 15, to: 18 },
	{ key: 'evening', label: 'Wieczór', hours: '18–24', from: 18, to: 24 }
] as const;
export type DayPart = (typeof DAY_PARTS)[number]['key'];

/** Dzień tygodnia: 0 = poniedziałek … 6 = niedziela. */
export const WEEKDAYS = [
	{ short: 'Pn', label: 'Poniedziałek' },
	{ short: 'Wt', label: 'Wtorek' },
	{ short: 'Śr', label: 'Środa' },
	{ short: 'Cz', label: 'Czwartek' },
	{ short: 'Pt', label: 'Piątek' },
	{ short: 'So', label: 'Sobota' },
	{ short: 'Nd', label: 'Niedziela' }
] as const;

export interface PatternConclusion {
	kind: 'weekday' | 'weekday_part';
	weekday: number;
	/** null dla wniosku o całym dniu */
	part: DayPart | null;
	/** średnia w tym dniu tygodnia (i porze) minus średnia ze wszystkich dni (w tej porze) */
	diff_kcal: number;
	average_kcal: number;
	baseline_kcal: number;
	/** z ilu dni tego dnia tygodnia pochodzi średnia */
	days: number;
	/** gotowe zdanie po polsku */
	text: string;
}

export interface WeekdayPatterns {
	/** zamknięte dni (bez dzisiejszego) */
	window: { from: string; to: string; days: number };
	timezone: string;
	thresholds: {
		min_logged_days: number;
		min_days_per_weekday: number;
		min_diff_kcal: number;
		min_part_diff_kcal: number;
		min_consistent_pct: number;
		/** ile najwyżej wniosków o porach dnia trafia do conclusions (wnioski o całych dniach bez limitu) */
		max_part_conclusions: number;
	};
	/** całe dni, także sprzed zapisu godzin; average_kcal = null, gdy brak dni z wpisami */
	weekdays: { weekday: number; days: number; average_kcal: number | null; enough_data: boolean }[];
	logged_days: number;
	average_kcal: number | null;
	/** oś pory dnia: tylko dni od times_since, w których znane są godziny posiłków */
	time_of_day: {
		times_since: string;
		from: string;
		/** dni użyte w mapie */
		days: number;
		/** dni z wpisami od `from`, pominięte, bo zbyt wiele kcal nie ma godziny */
		skipped_days: number;
		/** false = pór dnia jeszcze nie oceniamy: za mało dni z godzinami albo żaden dzień tygodnia nie ma dość dni */
		enough_data: boolean;
		/** zawsze 35 komórek: weekday 0..6 × DAY_PARTS; average_kcal = null, gdy days = 0 (0 = nic nie jedzono o tej porze) */
		cells: { weekday: number; part: DayPart; days: number; average_kcal: number | null; enough_data: boolean }[];
	};
	/** false = za mało dni na jakikolwiek wniosek (inny stan niż „brak wyraźnych wzorców”) */
	enough_data: boolean;
	conclusions: PatternConclusion[];
}
