import { beforeEach, describe, expect, it } from 'vitest';
import { applyOps, entryState, foodKey, mealTotals, toMeal, type Meal, type Product } from '../meal';
import { NUTRIENT_KEYS } from '../nutrients';
import { NoCorrectionError, readCorrection } from './corrections';
import { claimPendingMeal, db, deleteFoodLog, enqueueMeal, failPendingMeal, insertFoodLog, pendingByClientKey, pendingMealById, rescaleFoodLog, retryPendingMeal } from './db';
import { once } from './idempotency';
import { handleRpc } from './mcp';
import { copyMeal, createMeal, getEntry, MealConflict, MealNotFound, patchMeal, restoreMeal, undoMeal, usualMeals } from './meals';
import { deletePreference, listPreferences, renamePreference, withPreferences } from './preferences';
import { needsReview } from './review';

const UID = 1;
const DAY = '2026-12-30';
const SANDWICH = {
	name: 'Kanapka z serem',
	meal: null,
	quantity: 170,
	units: 'g',
	calories: 482,
	protein: 19.3,
	fat: 27.6,
	carbs: 38.9,
	nutrients: { sodium: 900, fiber: 3, sat_fat: 11 },
	eaten_time: '08:15',
	meta: {
		source: 'photo' as const,
		confidence: 'medium',
		auto: true,
		review: true,
		photo_key: 'x/u1-a.jpg',
		items: [
			{ name: 'Chleb żytni', grams: 80, calories: 200, protein_g: 6, fat_g: 1.2, carbs_g: 38 },
			{ name: 'Ser żółty, plastry', grams: 50, calories: 180, protein_g: 13, fat_g: 14, carbs_g: 0.5 },
			{ name: 'Majonez', grams: 40, calories: 102, protein_g: 0.3, fat_g: 12.4, carbs_g: 0.4 }
		]
	}
};
const PROTEIN_CHEESE: Product = { name: 'Ser wysokobiałkowy', brand: 'Przykładowa', source: 'off', ref: '5900000000017', per100: { kcal: 200, protein: 32, fat: 8, carbs: 0, nutrients: { sodium: 700 } } };
const LIGHT_MAYO: Product = { name: 'Majonez light', source: 'ai', per100: { kcal: 130, protein: 0.6, fat: 11, carbs: 7 } };

const add = (over = {}) => insertFoodLog(UID, { ...SANDWICH, ...over }, DAY).id;
const meal = (id: number): Meal => toMeal(getEntry(UID, id));

beforeEach(() => {
	expect(process.env.FITDRIFT_DB).toBe(':memory:');
	for (const t of ['users', 'food_logs', 'meal_revisions', 'idempotency_keys', 'food_preferences', 'pending_meals', 'settings', 'ai_usage']) db().exec(`DELETE FROM ${t}`);
});

describe('składniki posiłku', () => {
	it('odczyt wpisu niczego nie zmienia w sumach, także w mikroskładnikach', () => {
		const t = mealTotals(meal(add()).items);
		expect(t).toMatchObject({ kcal: 482, protein: 19.3, fat: 27.6, carbs: 38.9, incomplete: false });
		expect(t.nutrients).toEqual({ sodium: 900, fiber: 3, sat_fat: 11 });
	});

	it('zmiana jednego składnika zostawia pozostałe identyczne', () => {
		const id = add();
		const before = meal(id);
		const { entry, diff } = patchMeal(UID, id, [{ op: 'set_quantity', item: 'i2', grams: 40 }]);
		const after = toMeal(entry);
		expect(after.items[0]).toEqual(before.items[0]);
		expect(after.items[2]).toEqual(before.items[2]);
		expect(after.items[1]).toMatchObject({ grams: 40, calories: 144, protein_g: 10.4, fat_g: 11.2 });
		expect(entry).toMatchObject({ calories: 446, quantity: 160, eaten_time: '08:15' });
		expect(diff).toMatchObject({ before: { kcal: 482 }, after: { kcal: 446 }, items: [{ kind: 'changed', grams: [50, 40] }] });
		expect(diff.items).toHaveLength(1);
	});

	it('wielokrotne zmiany ilości nie gubią dokładności', () => {
		const id = add();
		for (const grams of [33.3, 7, 111, 0.3, 50]) patchMeal(UID, id, [{ op: 'set_quantity', item: 'i2', grams }]);
		expect(getEntry(UID, id)).toMatchObject({ calories: 482, protein: 19.3, fat: 27.6, carbs: 38.9, quantity: 170, sodium: 900 });
	});

	it('cofa krok po kroku do dokładnie tego samego wpisu', () => {
		const id = add();
		const start = getEntry(UID, id);
		patchMeal(UID, id, [{ op: 'remove', item: 'i3' }]);
		const middle = getEntry(UID, id);
		patchMeal(UID, id, [{ op: 'set_date', date: '2026-12-29' }, { op: 'rename_meal', name: 'Śniadanie' }]);
		expect(undoMeal(UID, id).entry).toEqual(middle);
		expect(undoMeal(UID, id)).toMatchObject({ entry: start, can_undo: false });
		expect(() => undoMeal(UID, id)).toThrow(MealConflict);
	});

	it('nie cofa, gdy wpis zmieniono potem w starym widoku', () => {
		const id = add();
		patchMeal(UID, id, [{ op: 'set_quantity', item: 'i1', grams: 100 }]);
		rescaleFoodLog(UID, id, 95);
		const now = getEntry(UID, id);
		expect(() => undoMeal(UID, id)).toThrow(MealConflict);
		expect(getEntry(UID, id)).toEqual(now);
	});

	it('stary widok i składniki zgadzają się po przeskalowaniu', () => {
		const id = add();
		patchMeal(UID, id, [{ op: 'replace', item: 'i2', product: PROTEIN_CHEESE }]);
		const q = getEntry(UID, id);
		rescaleFoodLog(UID, id, q.quantity! * 2);
		const row = getEntry(UID, id);
		const t = mealTotals(toMeal(row).items);
		expect(Math.abs(t.kcal! - row.calories!)).toBeLessThanOrEqual(2);
		expect(Math.abs(t.nutrients.sodium! - row.sodium!)).toBeLessThanOrEqual(row.sodium! * 0.02);
	});

	it('odrzuca poprawkę zrobioną na nieaktualnej wersji i nie zapisuje połowy operacji', () => {
		const id = add();
		const { tag } = getEntry(UID, id);
		patchMeal(UID, id, [{ op: 'set_quantity', item: 'i1', grams: 60 }]);
		const now = getEntry(UID, id);
		expect(() => patchMeal(UID, id, [{ op: 'remove', item: 'i1' }], { tag })).toThrow(MealConflict);
		expect(() => patchMeal(UID, id, [{ op: 'remove', item: 'i1' }, { op: 'remove', item: 'nie-ma' }])).toThrow();
		expect(getEntry(UID, id)).toEqual(now);
	});

	it('odrzuca złe liczby', () => {
		const m = meal(add());
		for (const grams of [0, -5, NaN, Infinity, 1e9, '40' as unknown as number]) expect(() => applyOps(m, [{ op: 'set_quantity', item: 'i1', grams }])).toThrow();
	});

	it('wpis bez składników i bez gramatury daje się edytować', () => {
		const id = add({ quantity: 2, units: 'Each', meta: null, name: 'Pączek' });
		expect(meal(id).items).toMatchObject([{ id: 'i1', name: 'Pączek', grams: 0, calories: 482 }]);
		patchMeal(UID, id, [{ op: 'scale', factor: 0.5 }]);
		expect(getEntry(UID, id)).toMatchObject({ calories: 241, quantity: 1, units: 'Each', sodium: 450 });
		patchMeal(UID, id, [{ op: 'set_quantity', item: 'i1', grams: 60 }]);
		expect(getEntry(UID, id)).toMatchObject({ calories: 241, quantity: 60, units: 'g', sodium: 450 });
	});

	it('porcja w sztukach zostaje porcją', () => {
		const id = add({ name: 'Jabłko', quantity: 1, units: 'sztuka (182 g)', calories: 95, protein: 0.5, fat: 0.3, carbs: 25, nutrients: {}, meta: { source: 'search', portion: { label: 'sztuka', grams: 182 } } });
		patchMeal(UID, id, [{ op: 'set_portion', item: 'i1', portion: { label: 'sztuka', grams: 182 }, amount: 2 }]);
		expect(getEntry(UID, id)).toMatchObject({ quantity: 2, units: 'sztuka (364 g)', calories: 190 });
	});

	it('nieznane kcal to wpis niepełny, a nie zero', () => {
		const id = createMeal(UID, { items: [{ id: 'i1', name: 'Coś', grams: 100, calories: 0, protein_g: 0, fat_g: 0, carbs_g: 0, source: 'off', per100: { kcal: null, protein: null, fat: null, carbs: null } }], date: DAY, source: 'barcode' }).id;
		const e = getEntry(UID, id);
		expect(e.calories).toBeNull();
		expect(entryState(e)).toBe('incomplete');
	});

	it('stan wpisu: szacunek → potwierdzony; potwierdzenie nie rusza wartości', () => {
		const id = add();
		expect(entryState(getEntry(UID, id))).toBe('estimated');
		const { entry } = patchMeal(UID, id, [{ op: 'verify' }]);
		expect(entryState(entry)).toBe('verified');
		expect(JSON.parse(entry.meta!)).not.toHaveProperty('review');
		for (const k of ['calories', 'protein', 'fat', 'carbs', 'quantity', ...NUTRIENT_KEYS] as const) expect(entry[k]).toBe(k === 'quantity' ? 170 : ({ calories: 482, protein: 19.3, fat: 27.6, carbs: 38.9, sodium: 900, fiber: 3, sat_fat: 11 } as Record<string, number>)[k] ?? null);
	});

	it('cudzy wpis nie istnieje', () => {
		const id = add();
		expect(() => patchMeal(2, id, [{ op: 'verify' }])).toThrow(MealNotFound);
		expect(() => copyMeal(2, id, DAY, null)).toThrow(MealNotFound);
	});
});

describe('usuwanie, kopiowanie, powtórki', () => {
	it('usunięty wpis wraca bez zmian', () => {
		const id = add();
		const e = getEntry(UID, id);
		deleteFoodLog(UID, id);
		expect(restoreMeal(UID, id)).toEqual(e);
		expect(() => restoreMeal(UID, id)).toThrow(MealNotFound);
	});

	it('kopia ma te same wartości, bez zdjęcia i znacznika sprawdzenia', () => {
		const e = copyMeal(UID, add(), '2026-12-31', '13:00');
		expect(e).toMatchObject({ date: '2026-12-31', eaten_time: '13:00', calories: 482, sodium: 900 });
		expect(JSON.parse(e.meta!)).not.toHaveProperty('photo_key');
		expect(JSON.parse(e.meta!)).not.toHaveProperty('review');
	});

	it('ten sam klucz zapisuje raz, a nieudany zapis nie zajmuje klucza', () => {
		const first = once(UID, 'klucz-0001', () => insertFoodLog(UID, SANDWICH, DAY));
		expect(once(UID, 'klucz-0001', () => insertFoodLog(UID, SANDWICH, DAY))).toEqual(first);
		expect((db().prepare('SELECT COUNT(*) AS n FROM food_logs').get() as { n: number }).n).toBe(1);
		expect(() => once(UID, 'klucz-0002', () => { insertFoodLog(UID, SANDWICH, DAY); throw new Error('awaria'); })).toThrow('awaria');
		expect((db().prepare('SELECT COUNT(*) AS n FROM food_logs').get() as { n: number }).n).toBe(1);
		expect(once(UID, 'klucz-0002', () => 'ok')).toBe('ok');
	});

	it('ostatnie i częste liczą tę samą nazwę raz', () => {
		const today = new Date().toISOString().slice(0, 10);
		for (const name of ['Owsianka', 'owsianka', 'Zupa']) insertFoodLog(UID, { ...SANDWICH, name }, today);
		const { recent, frequent } = usualMeals(UID);
		expect(recent.map((m) => m.name)).toEqual(['Zupa', 'owsianka']);
		expect(frequent).toMatchObject([{ name: 'owsianka', times: 2 }]);
	});
});

describe('kolejka', () => {
	const put = (key: string | null) => enqueueMeal(UID, { date: DAY, text: 'zupa', image: null, eaten_time: '12:30', client_key: key });

	it('klucz z telefonu jest unikalny dla konta', () => {
		const id = put('telefon-01');
		expect(pendingByClientKey(UID, 'telefon-01')).toBe(id);
		expect(pendingByClientKey(2, 'telefon-01')).toBeNull();
		expect(() => put('telefon-01')).toThrow();
	});

	it('po błędzie czeka przed kolejną próbą, na końcu daje się ponowić ręcznie', () => {
		const id = put(null);
		expect(claimPendingMeal()?.id).toBe(id);
		failPendingMeal(id, 0, 'timeout');
		expect(pendingMealById(id)).toMatchObject({ status: 'queued', attempts: 1 });
		expect(claimPendingMeal()).toBeNull();
		failPendingMeal(id, 4, 'timeout');
		expect(pendingMealById(id)?.status).toBe('error');
		expect(retryPendingMeal(2, id)).toBe(false);
		expect(retryPendingMeal(UID, id, 'zupa pomidorowa')).toBe(true);
		expect(claimPendingMeal()).toMatchObject({ id, text: 'zupa pomidorowa', eaten_time: '12:30' });
	});

	it('próg sprawdzania', () => {
		expect(['high', 'medium', 'low'].map((c) => needsReview('low', c))).toEqual([false, false, true]);
		expect(['high', 'medium', 'low'].map((c) => needsReview('medium', c))).toEqual([false, true, true]);
		expect(needsReview('never', 'low')).toBe(false);
		expect(needsReview('always', 'high')).toBe(true);
	});
});

describe('zapamiętane produkty', () => {
	const estimate = (name: string) => ({ name: 'Tost', quantity: 50, unit: 'g', calories: 180, protein_g: 13, fat_g: 14, carbs_g: 0.5, note: null, items: [{ name, grams: 50, calories: 180, protein_g: 13, fat_g: 14, carbs_g: 0.5 }] });

	it('podmiana uczy, a następny szacunek z niej korzysta i zachowuje gramaturę', () => {
		patchMeal(UID, add(), [{ op: 'replace', item: 'i2', product: PROTEIN_CHEESE }]);
		expect(listPreferences(UID)).toMatchObject([{ phrase: 'Ser żółty, plastry', product: { ref: '5900000000017' } }]);
		const food = withPreferences(UID, estimate('ser zolty plastry'));
		expect(food).toMatchObject({ calories: 100, protein_g: 16, items: [{ name: 'Ser wysokobiałkowy', grams: 50, was: 'ser zolty plastry', source: 'off' }] });
		expect(withPreferences(UID, estimate('Ser biały')).calories).toBe(180);
		expect(withPreferences(2, estimate('Ser żółty, plastry')).calories).toBe(180);
	});

	it('szacunek AI ani agent niczego nie zapamiętują', () => {
		patchMeal(UID, add(), [{ op: 'replace', item: 'i3', product: LIGHT_MAYO }]);
		patchMeal(UID, add(), [{ op: 'replace', item: 'i2', product: PROTEIN_CHEESE }], { actor: 'ai' });
		expect(listPreferences(UID)).toEqual([]);
	});

	it('pamięć można zmienić i skasować', () => {
		patchMeal(UID, add(), [{ op: 'replace', item: 'i2', product: PROTEIN_CHEESE }]);
		const [{ id }] = listPreferences(UID);
		expect(renamePreference(UID, id, 'mój ser')).toBe(true);
		expect(withPreferences(UID, estimate('Mój ser')).calories).toBe(100);
		expect(deletePreference(2, id)).toBe(false);
		expect(deletePreference(UID, id)).toBe(true);
	});

	it('foodKey', () => expect(foodKey('  Żółty SER, 30% ')).toBe('zolty ser 30%'));
});

describe('poprawka słowami', () => {
	it('majonez light, ser 40 g i mój stały ser: dwie operacje, chleb nietknięty', () => {
		const id = add();
		patchMeal(UID, add(), [{ op: 'replace', item: 'i2', product: PROTEIN_CHEESE }]);
		const prefs = listPreferences(UID);
		const before = meal(id);
		const ops = readCorrection(
			{
				changes: [
					{ action: 'replace', item: 'i3', name: 'Majonez light', kcal_100g: 130, protein_100g: 0.6, fat_100g: 11, carbs_100g: 7 },
					{ action: 'replace', item: 'i2', remembered: prefs[0].id, grams: 40 }
				]
			},
			before,
			prefs
		);
		const { entry, diff } = patchMeal(UID, id, ops, { actor: 'ai' });
		const after = toMeal(entry);
		expect(after.items[0]).toEqual(before.items[0]);
		expect(after.items[1]).toMatchObject({ name: 'Ser wysokobiałkowy', grams: 40, calories: 80 });
		expect(after.items[2]).toMatchObject({ name: 'Majonez light', grams: 40, calories: 52, was: 'Majonez' });
		expect(entry.calories).toBe(200 + 80 + 52);
		expect(diff.items).toHaveLength(2);
	});

	it('odrzuca zmyślone składniki, puste odpowiedzi i zmiany bez wartości', () => {
		const m = meal(add());
		for (const changes of [[], null, [{ action: 'remove', item: 'i9' }], [{ action: 'replace', item: 'i1', name: 'Coś' }], [{ action: 'quantity', item: 'i1', grams: -3 }]])
			expect(() => readCorrection({ changes }, m, [])).toThrow(NoCorrectionError);
	});
});

describe('MCP', () => {
	const call = async (name: string, args: Record<string, unknown>) => {
		const r = (await handleRpc({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, { id: UID } as never)) as { result: { isError?: boolean; content: { text: string }[] } };
		return { error: !!r.result.isError, text: r.result.content[0].text };
	};

	it('agent poprawia jeden składnik, cofa i nie dubluje ponowionej poprawki', async () => {
		const id = add();
		const args = { id, request_id: 'abc', changes: [{ action: 'quantity', item: 'i2', grams: 100 }] };
		expect(JSON.parse((await call('correct_meal', args)).text)).toMatchObject({ after: { kcal: 662 }, meal: { totals: { kcal: 662 } } });
		await call('correct_meal', args);
		expect(getEntry(UID, id).calories).toBe(662);
		await call('correct_meal', { id, undo: true });
		expect(getEntry(UID, id).calories).toBe(482);
		expect((await call('correct_meal', { id, changes: [{ action: 'remove', item: 'zzz' }] })).error).toBe(true);
		expect((await call('get_meal', { id: 9999 })).error).toBe(true);
	});

	it('add_meal z request_id dodaje raz', async () => {
		const a = JSON.parse((await call('add_meal', { name: 'Kawa', calories: 5, request_id: 'r1' })).text);
		const b = JSON.parse((await call('add_meal', { name: 'Kawa', calories: 5, request_id: 'r1' })).text);
		expect(b.added.id).toBe(a.added.id);
		expect(b.day.entries).toHaveLength(1);
	});
});
