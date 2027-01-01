/** Teksty nowych widoków po polsku i angielsku. Reszta aplikacji zostaje po polsku. */
import { getContext, setContext } from 'svelte';
import type { NutrientKey } from '../nutrients';

const pl = {
	today: 'Dziś', yesterday: 'Wczoraj', diary: 'Dziennik', recipes: 'Przepisy', insights: 'Wykresy', settings: 'Ustawienia',
	prevDay: 'Poprzedni dzień', nextDay: 'Następny dzień', of: 'z', protein: 'Białko', carbs: 'Węgle', fat: 'Tłuszcz',
	logFood: 'Dodaj jedzenie', describe: 'Co było do jedzenia?', more: 'Ostatnie i produkty', camera: 'Zrób zdjęcie', gallery: 'Galeria', voice: 'Głos', barcode: 'Kod kreskowy', photo: 'Aparat',
	nothingYet: 'Nic jeszcze nie zapisano', whatAte: 'Co zjadłeś lub zjadłaś? Np. dwa jajka i kromka chleba', send: 'Zapisz opis', search: 'Produkty', recent: 'Ostatnie', frequent: 'Często',
	again: 'Dodaj ponownie', when: 'Kiedy', now: 'teraz', close: 'Zamknij', cancel: 'Anuluj', back: 'Wróć', add: 'Dodaj', save: 'Zapisz', retry: 'Ponów', discard: 'Odrzuć', delete: 'Usuń', undo: 'Cofnij',
	noResults: 'Brak wyników', searching: 'Szukam…', grams: 'gramy', amount: 'Ilość', unit: 'Jednostka',
	waitingHere: 'Zapisane w telefonie, czeka na połączenie', sending: 'Wysyłam…', analysing: 'Liczę. Możesz zamknąć aplikację.', queued: 'W kolejce. Możesz zamknąć aplikację.', failed: 'Nie udało się policzyć',
	waitingCount: 'oczekuje', photoMeal: 'Zdjęcie posiłku', voiceMeal: 'Nagranie', added: 'Dodano', removed: 'Usunięto', copied: 'Skopiowano na dziś', undone: 'Cofnięto',
	listening: 'Słucham', stop: 'Zakończ nagranie', micDenied: 'Brak dostępu do mikrofonu. Możesz dyktować z klawiatury telefonu.', micShort: 'Nagranie jest puste. Spróbuj jeszcze raz.',
	estimated: 'szacunek', verified: 'potwierdzone', incomplete: 'niepełne', logged: 'z bazy', pending: 'liczę', looksRight: 'Zgadza się',
	ingredients: 'Składniki', addIngredient: 'Dodaj składnik', replace: 'Zamień', remove: 'Usuń składnik', values: 'Wartości na 100 g', correctPlaceholder: 'Np. majonez był light, sera było 40 g', correct: 'Popraw', correcting: 'Poprawiam…',
	before: 'było', after: 'jest', noChange: 'Sumy bez zmian', duplicate: 'Powtórz dziś', time: 'Godzina', day: 'Dzień', nutrients: 'Witaminy i minerały', total: 'Razem', wholeMeal: 'Cały posiłek',
	from: 'rozpoznane jako', remembered: 'zapamiętany wybór', noKcal: 'brak kcal', noEntries: 'Brak wpisów', older: 'Starsze', newer: 'Nowsze', estShare: 'z szacunków', approx: 'około', unknownGrams: 'ilość nieznana',
	offline: 'Brak połączenia', retryLater: 'Nie udało się. Spróbuj ponownie.', quota: 'Dzienny limit analiz się skończył. Wyszukiwarka i kody działają dalej.', conflict: 'Wpis zmienił się w międzyczasie. Pokazuję aktualny.', notUnderstood: 'Nie wiem, co poprawić. Napisz, który składnik się nie zgadza.', notFoundProduct: 'Nie ma tego kodu w bazie. Opisz produkt słowami.', aiDown: 'Analiza jest teraz niedostępna. Spróbuj za chwilę.',
	weight: 'Waga', details: 'Szczegóły', proteinOf: 'białka', carbsOf: 'węgli', fatOf: 'tłuszczu', latest: 'Ostatni posiłek', editMeal: 'Popraw posiłek', photoOf: 'Zdjęcie posiłku', remember: 'Zapamiętane na przyszłość', addDetails: 'Dopisz, co to było', dial: 'Energia dnia', mealName: 'Nazwa', movedTo: 'Przeniesiono na', storageFull: 'Telefon nie pozwolił zapisać. Zostań na tej stronie do końca wysyłania.',
	goal: 'cel', calories: 'Kalorie', thisWeek: 'Ten tydzień', lastWeek: 'Poprzedni tydzień', prevWeek: 'Wcześniejszy tydzień', nextWeek: 'Późniejszy tydzień', dailyAverage: 'średnio', todaySoFar: 'na razie', weekGoals: 'Cele w tym tygodniu', allGoals: 'wszystkie', weekNoteToday: 'Średnia i cele pojawią się po pierwszym pełnym dniu',
	dayView: 'Podgląd', backToDiary: 'Wróć do dziennika', pickWeek: 'Wybierz tydzień', prevMonth: 'Poprzedni miesiąc', nextMonth: 'Następny miesiąc', goals: 'cele', meals: 'Posiłki', course: 'Jak narastał dzień', usualDays: 'Twoje zwykłe dni', uncertainty: 'niepewność', halfBy: 'Połowa energii do', usuallyBy: 'zwykle', asUsual: 'tak jak zwykle', soFarBy: 'Do', touchChart: 'Dotknij wykresu, żeby zobaczyć godzinę', beforeFirst: 'przed pierwszym posiłkiem', noUsual: 'Twój zwykły dzień pojawi się tu po pięciu dniach z godzinami posiłków.', untimed: 'Posiłki bez godziny, których tu nie widać', biggest: 'Najwięcej energii', mostProtein: 'Najwięcej białka', firstLast: 'Od pierwszego do ostatniego', againstUsual: 'Na tle zwykłego dnia', similar: 'podobnie', moreThan: 'więcej', lessThan: 'mniej', withinError: 'różnica mniejsza niż niepewność', ofEnergy: 'energii dnia',
	noData: 'brak danych', limit: 'limit', otherNutrients: 'Cukry, błonnik i tłuszcze', noMicro: 'Te posiłki nie mają danych o witaminach i minerałach.', refNote: '100% to dzienna norma dla osoby dorosłej (UE), a przy sodzie, cukrach i tłuszczach nasyconych górny limit.', leastNote: '≥ znaczy co najmniej, bo nie każdy posiłek ma te dane.', addWeight: 'Dodaj wagę', weightSaved: 'Zapisano wagę', lastWeight: 'Ostatnio'
};
const en: typeof pl = {
	today: 'Today', yesterday: 'Yesterday', diary: 'Diary', recipes: 'Recipes', insights: 'Insights', settings: 'Settings',
	prevDay: 'Previous day', nextDay: 'Next day', of: 'of', protein: 'Protein', carbs: 'Carbs', fat: 'Fat',
	logFood: 'Log food', describe: 'What did you eat?', more: 'Recent and products', camera: 'Take a photo', gallery: 'Gallery', voice: 'Voice', barcode: 'Barcode', photo: 'Camera',
	nothingYet: 'Nothing logged yet', whatAte: 'What did you eat? E.g. two eggs and a slice of bread', send: 'Log this', search: 'Products', recent: 'Recent', frequent: 'Often',
	again: 'Log again', when: 'When', now: 'now', close: 'Close', cancel: 'Cancel', back: 'Back', add: 'Add', save: 'Save', retry: 'Try again', discard: 'Discard', delete: 'Delete', undo: 'Undo',
	noResults: 'No results', searching: 'Searching…', grams: 'grams', amount: 'Amount', unit: 'Unit',
	waitingHere: 'Saved on this phone, waiting for a connection', sending: 'Sending…', analysing: 'Estimating. You can close the app.', queued: 'In the queue. You can close the app.', failed: 'Couldn’t estimate this',
	waitingCount: 'waiting', photoMeal: 'Meal photo', voiceMeal: 'Voice note', added: 'Added', removed: 'Removed', copied: 'Copied to today', undone: 'Undone',
	listening: 'Listening', stop: 'Stop recording', micDenied: 'No access to the microphone. You can dictate with your phone’s keyboard.', micShort: 'The recording is empty. Try again.',
	estimated: 'estimated', verified: 'verified', incomplete: 'incomplete', logged: 'from database', pending: 'estimating', looksRight: 'Looks right',
	ingredients: 'Ingredients', addIngredient: 'Add ingredient', replace: 'Replace', remove: 'Remove ingredient', values: 'Values per 100 g', correctPlaceholder: 'E.g. the mayo was light, the cheese was 40 g', correct: 'Correct', correcting: 'Correcting…',
	before: 'before', after: 'now', noChange: 'Totals unchanged', duplicate: 'Log again today', time: 'Time', day: 'Day', nutrients: 'Vitamins and minerals', total: 'Total', wholeMeal: 'Whole meal',
	from: 'recognised as', remembered: 'remembered choice', noKcal: 'no kcal', noEntries: 'No entries', older: 'Older', newer: 'Newer', estShare: 'from estimates', approx: 'about', unknownGrams: 'amount unknown',
	offline: 'No connection', retryLater: 'That didn’t work. Try again.', quota: 'Today’s AI estimates are used up. Search and barcodes still work.', conflict: 'This entry changed in the meantime. Showing the current one.', notUnderstood: 'I don’t know what to correct. Say which ingredient is off.', notFoundProduct: 'That code isn’t in the database. Describe the product instead.', aiDown: 'Estimates are unavailable right now. Try again in a moment.',
	weight: 'Weight', details: 'Details', proteinOf: 'protein', carbsOf: 'carbs', fatOf: 'fat', latest: 'Latest meal', editMeal: 'Edit meal', photoOf: 'Meal photo', remember: 'Remembered for next time', addDetails: 'Add what it was', dial: 'Energy of the day', mealName: 'Name', movedTo: 'Moved to', storageFull: 'This phone couldn’t store it. Stay on this page until it is sent.',
	goal: 'goal', calories: 'Calories', thisWeek: 'This week', lastWeek: 'Last week', prevWeek: 'Earlier week', nextWeek: 'Later week', dailyAverage: 'average', todaySoFar: 'so far', weekGoals: 'Goals this week', allGoals: 'all', weekNoteToday: 'Averages and goals appear after the first full day',
	dayView: 'View', backToDiary: 'Back to diary', pickWeek: 'Choose a week', prevMonth: 'Previous month', nextMonth: 'Next month', goals: 'goals', meals: 'Meals', course: 'How the day built up', usualDays: 'Your usual days', uncertainty: 'uncertainty', halfBy: 'Half the energy by', usuallyBy: 'usually', asUsual: 'same as usual', soFarBy: 'By', touchChart: 'Touch the chart to see a time', beforeFirst: 'before the first meal', noUsual: 'Your usual day appears here after five days with meal times.', untimed: 'Meals without a time, not shown here', biggest: 'Most energy', mostProtein: 'Most protein', firstLast: 'First to last', againstUsual: 'Against a usual day', similar: 'similar', moreThan: 'more', lessThan: 'less', withinError: 'the difference is within the uncertainty', ofEnergy: 'of the day’s energy',
	noData: 'no data', limit: 'limit', otherNutrients: 'Sugars, fibre and fats', noMicro: 'These meals have no data on vitamins and minerals.', refNote: '100% is the daily reference for an adult (EU), or the upper limit for sodium, sugars and saturated fat.', leastNote: '≥ means at least, because not every meal has this data.', addWeight: 'Add weight', weightSaved: 'Weight saved', lastWeight: 'Last'
};
export type Msgs = typeof pl;
export type Lang = 'pl' | 'en';
export const msgs = (lang: Lang): Msgs => (lang === 'en' ? en : pl);

const KEY = Symbol('rhoe');
export interface Ui {
	t: Msgs;
	lang: Lang;
	num: (n: number | null | undefined, digits?: number) => string;
	day: (date: string, today: string) => string;
	range: (from: string, to: string) => string;
}
export function makeUi(lang: Lang): Ui {
	const t = msgs(lang);
	const locale = lang === 'en' ? 'en-GB' : 'pl-PL';
	return {
		t,
		lang,
		num: (n, digits = 0) => (n == null ? '–' : n.toLocaleString(locale, { maximumFractionDigits: digits })),
		day: (date, today) => {
			if (date === today) return t.today;
			const [y, m, d] = today.split('-').map(Number);
			if (date === new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10)) return t.yesterday;
			return new Date(`${date}T12:00:00`).toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' });
		},
		range: (from: string, to: string) => new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).formatRange(new Date(`${from}T12:00:00`), new Date(`${to}T12:00:00`))
	};
}
export const provideUi = (get: () => Ui) => setContext(KEY, get);
export const useUi = () => getContext<() => Ui>(KEY);

const NUTRIENTS_EN: Record<NutrientKey, string> = { sugars: 'Sugars', fiber: 'Fibre', sat_fat: 'Saturated', mono_fat: 'Monounsaturated', poly_fat: 'Polyunsaturated', sodium: 'Sodium', potassium: 'Potassium', calcium: 'Calcium', magnesium: 'Magnesium', iron: 'Iron', zinc: 'Zinc', vit_c: 'Vitamin C', vit_d: 'Vitamin D', vit_b12: 'Vitamin B12' };
export const nutrientName = (lang: Lang, key: NutrientKey, polish: string) => (lang === 'en' ? NUTRIENTS_EN[key] : polish);

/** Godzina HH:MM w strefie aplikacji, tej samej, w której serwer liczy dni. */
export const clock = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw', hour: '2-digit', minute: '2-digit' }).format(new Date());
