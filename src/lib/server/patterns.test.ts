import { beforeEach, describe, expect, it } from 'vitest';
import { addDays, db } from './db';
import { insights } from './insights';
import { MIN_DAYS_PER_WEEKDAY, MIN_LOGGED_DAYS, TIMES_SINCE, weekdayOf, weekdayPatterns } from './patterns';

const USER = 1;
/** czwartek 24.12.2026, 12:00 w Warszawie; ostatni zamknięty dzień to środa 23.12 */
const NOW = new Date('2026-12-24T11:00:00Z');
const LAST = '2026-12-23';
const [MON, WED, SAT, SUN] = [0, 2, 5, 6];

function eat(date: string, kcal: number | null, time: string | null = '12:30', user = USER, deleted = 0) {
	db()
		.prepare('INSERT INTO food_logs (user_id, date, name, calories, deleted, eaten_time) VALUES (?, ?, ?, ?, ?, ?)')
		.run(user, date, 'test', kcal, deleted, time);
}

/** `n` dni wstecz od LAST włącznie; kcal = null oznacza dzień bez wpisu. */
function fill(n: number, kcal: (weekday: number, date: string) => number | null, time: string | null = '12:30') {
	for (let i = 0; i < n; i++) {
		const date = addDays(LAST, -i);
		const v = kcal(weekdayOf(date), date);
		if (v != null) eat(date, v, time);
	}
}

const run = (days?: number, now = NOW) => weekdayPatterns(USER, days, now);
const cell = (p: ReturnType<typeof run>, weekday: number, part: string) =>
	p.time_of_day.cells.find((c) => c.weekday === weekday && c.part === part)!;

beforeEach(() => {
	expect(process.env.FITDRIFT_DB).toBe(':memory:');
	db().exec('DELETE FROM food_logs');
});

describe('średnie dni tygodnia', () => {
	it('numeruje dni od poniedziałku', () => {
		expect(weekdayOf('2026-12-21')).toBe(MON);
		expect(weekdayOf('2026-12-27')).toBe(SUN);
	});

	it('sumuje wpisy dnia i uśrednia po dniach', () => {
		eat('2026-12-19', 1000, '09:00');
		eat('2026-12-19', 1000, '19:00');
		eat('2026-12-12', 3000, '19:00');
		const p = run();
		expect(p.weekdays[SAT]).toEqual({ weekday: SAT, days: 2, average_kcal: 2500, enough_data: false });
		expect(cell(p, SAT, 'morning').average_kcal).toBe(500);
		expect(cell(p, SAT, 'evening').average_kcal).toBe(2000);
	});

	it('pomija usunięte wpisy i cudze konta', () => {
		eat('2026-12-19', 2000);
		eat('2026-12-19', 900, '12:30', USER, 1);
		eat('2026-12-19', 900, '12:30', 2);
		expect(run().weekdays[SAT].average_kcal).toBe(2000);
	});
});

describe('brakujące dni', () => {
	it('dzień bez wpisów albo bez kalorii nie jest zerem', () => {
		eat('2026-12-19', 2000);
		eat('2026-12-12', null);
		const p = run();
		expect(p.logged_days).toBe(1);
		expect(p.weekdays[SAT]).toMatchObject({ days: 1, average_kcal: 2000 });
		expect(p.weekdays[MON]).toMatchObject({ days: 0, average_kcal: null });
		expect(cell(p, MON, 'midday').average_kcal).toBeNull();
	});

	it('pora bez jedzenia w zapisanym dniu to prawdziwe 0', () => {
		eat('2026-12-19', 2000, '12:30');
		expect(cell(run(), SAT, 'evening')).toMatchObject({ days: 1, average_kcal: 0 });
	});

	it('niezapisane środy nie dają wniosku o środach', () => {
		fill(56, (w) => (w === WED ? null : 2000));
		const p = run();
		expect(p.enough_data).toBe(true);
		expect(p.conclusions).toEqual([]);
	});
});

describe('progi wniosków', () => {
	const noisy = (w: number, date: string) => (w === SAT ? 2600 : 2000) + (Number(date.slice(-2)) % 5) * 60;

	it('wyraźne soboty dają zdanie po polsku', () => {
		fill(56, noisy);
		const [first] = run().conclusions;
		expect(first).toMatchObject({ kind: 'weekday', weekday: SAT, part: null, days: 8 });
		expect(first.diff_kcal).toBe(first.average_kcal - first.baseline_kcal);
		expect(first.text).toMatch(/^W soboty jesz \+5\d0 kcal więcej niż średnio$/);
	});

	it('wniosek o porze dnia', () => {
		fill(49, () => 1500);
		for (let i = 0; i < 49; i++) {
			const date = addDays(LAST, -i);
			if (weekdayOf(date) === SAT) eat(date, 700, '20:00');
		}
		expect(run().conclusions.map((c) => c.text)).toEqual([
			'W soboty jesz +600 kcal więcej niż średnio',
			'W soboty wieczorem jesz +600 kcal więcej niż średnio o tej porze'
		]);
	});

	it('dwie soboty to za mało, nawet przy ogromnej różnicy', () => {
		fill(28, (w, date) => (w === SAT ? (date >= '2026-12-12' ? 5000 : null) : 2000));
		const p = run();
		expect(p.logged_days).toBeGreaterThanOrEqual(MIN_LOGGED_DAYS);
		expect(p.weekdays[SAT]).toMatchObject({ days: 2, enough_data: false });
		expect(p.conclusions).toEqual([]);
	});

	it('działa dokładnie od progu dni', () => {
		const from = (n: number) => {
			db().exec('DELETE FROM food_logs');
			let saturdays = 0;
			fill(56, (w) => (w === SAT ? (saturdays++ < n ? 3000 : null) : 2000));
			return run().conclusions.filter((c) => c.kind === 'weekday' && c.weekday === SAT).length;
		};
		expect(from(MIN_DAYS_PER_WEEKDAY - 1)).toBe(0);
		expect(from(MIN_DAYS_PER_WEEKDAY)).toBe(1);
	});

	it('za mało dni łącznie', () => {
		fill(MIN_LOGGED_DAYS - 1, (w) => (w === SAT ? 4000 : 2000));
		const p = run();
		expect(p.enough_data).toBe(false);
		expect(p.conclusions).toEqual([]);
	});

	it('20 dni z wpisami rozstrzelonych na 30 dni to nadal za mało, choć sobót jest 4', () => {
		// próg 21 dni łącznie obowiązuje nawet, gdy jeden dzień tygodnia ma już MIN_DAYS_PER_WEEKDAY dni
		const skip = new Set([0, 1, 2, 3, 5, 6, 7, 8, 9, 10]); // 10 dni bez wpisów; soboty (i = 4, 11, 18, 25) zostają
		const entry = (i: number) => eat(addDays(LAST, -i), weekdayOf(addDays(LAST, -i)) === SAT ? 4000 : 2000);
		for (let i = 0; i < 30; i++) if (!skip.has(i)) entry(i);
		const p = run();
		expect(p.logged_days).toBe(MIN_LOGGED_DAYS - 1);
		expect(p.weekdays[SAT].days).toBeGreaterThanOrEqual(MIN_DAYS_PER_WEEKDAY);
		expect(p.enough_data).toBe(false);
		expect(p.conclusions).toEqual([]);

		// jeden dzień więcej (poza sobotą) i ten sam wzorzec już się liczy
		entry(0);
		const q = run();
		expect(q.logged_days).toBe(MIN_LOGGED_DAYS);
		expect(q.enough_data).toBe(true);
		expect(q.conclusions.filter((c) => c.kind === 'weekday').map((c) => c.weekday)).toEqual([SAT]);
	});

	it('jedna uczta nie robi wzorca, także dla pory dnia', () => {
		fill(28, () => 2000);
		eat('2026-12-19', 3500, '21:00');
		const p = run();
		expect(p.weekdays[SAT].average_kcal).toBe(2875);
		expect(p.conclusions).toEqual([]);
	});

	it('dwie uczty z czterech sobót też nie', () => {
		fill(28, () => 2000);
		eat('2026-12-19', 1500, '21:00');
		eat('2026-12-12', 1500, '21:00');
		expect(run().conclusions).toEqual([]);
	});

	it('różnica w granicach zwykłego rozrzutu nie jest wnioskiem', () => {
		// co drugi dzień 1200/2800, soboty tylko trochę wyżej
		fill(56, (w, date) => (Number(date.slice(-2)) % 2 ? 1200 : 2800) + (w === SAT ? 250 : 0));
		expect(run().conclusions).toEqual([]);
	});
});

describe('oś pory dnia', () => {
	it('pomija dni sprzed zapisu godzin, ale liczy je w średnich dni', () => {
		eat(addDays(TIMES_SINCE, -1), 2000, '12:30'); // środa
		eat(TIMES_SINCE, 1800, '12:30'); // czwartek
		const p = run();
		expect(p.logged_days).toBe(2);
		expect(p.time_of_day).toMatchObject({ times_since: '2026-10-29', from: '2026-10-29', days: 1, skipped_days: 0 });
		expect(cell(p, WED, 'midday').average_kcal).toBeNull();
		expect(cell(p, 3, 'midday').average_kcal).toBe(1800);
	});

	it('dzień z kaloriami bez godziny jest pominięty, drobiazg do 10% nie przeszkadza', () => {
		eat('2026-12-19', 1000, '12:30');
		eat('2026-12-19', 1000, null);
		eat('2026-12-12', 1900, '12:30');
		eat('2026-12-12', 100, null);
		const p = run();
		expect(p.time_of_day).toMatchObject({ days: 1, skipped_days: 1 });
		expect(cell(p, SAT, 'midday')).toMatchObject({ days: 1, average_kcal: 1900 });
		expect(p.weekdays[SAT]).toMatchObject({ days: 2, average_kcal: 2000 });
	});

	it('granice pór: początek należy do pory, koniec do następnej', () => {
		const times = { '00:00': 'night', '04:59': 'night', '05:00': 'morning', '11:00': 'midday', '15:00': 'afternoon', '18:00': 'evening', '23:59': 'evening' };
		for (const [time, part] of Object.entries(times)) {
			db().exec('DELETE FROM food_logs');
			eat('2026-12-19', 700, time);
			expect(run().time_of_day.cells.filter((c) => c.average_kcal).map((c) => c.part), time).toEqual([part]);
		}
	});
});

describe('progi różnicy kcal', () => {
	/** 56 dni: 8 sobót po 2000 + excess, reszta po 2000; zwraca wnioski o całych sobotach. */
	const satExcess = (excess: number) => {
		db().exec('DELETE FROM food_logs');
		fill(56, (w) => (w === SAT ? 2000 + excess : 2000));
		return run().conclusions.filter((c) => c.kind === 'weekday' && c.weekday === SAT);
	};

	it('cały dzień: 149 kcal za mało, 150 i 200 to wniosek', () => {
		// przy 8 sobotach na 56 dni różnica względem średniej to 6/7 nadwyżki nad 2000 kcal
		expect(satExcess(174)).toEqual([]); // 149,1 kcal
		expect(satExcess(175)).toHaveLength(1); // 150,0 kcal
		expect(satExcess(175)[0].diff_kcal).toBe(150);
		expect(satExcess(233)[0].diff_kcal).toBe(200); // łapie próg podniesiony do 300
	});

	/** 56 dni po 2000 kcal w południe ( wszystkie z godziną) + extra wieczorem w soboty. */
	const satEvening = (extra: number) => {
		db().exec('DELETE FROM food_logs');
		fill(56, () => 2000, '12:30');
		for (let i = 0; i < 56; i++) {
			const date = addDays(LAST, -i);
			if (weekdayOf(date) === SAT) eat(date, extra, '20:00');
		}
		return run().conclusions.filter((c) => c.kind === 'weekday_part');
	};

	it('pora dnia: 99 kcal za mało, 100 i 340 to wniosek', () => {
		// sobota należy do 1/7 dni, więc średnia wszystkich wieczorów to extra/7, a różnica 6/7 * extra
		expect(satEvening(116)).toEqual([]); // 99,4 kcal
		expect(satEvening(117)).toHaveLength(1); // 100,3 kcal
		expect(satEvening(117)[0].diff_kcal).toBe(100);
		expect(satEvening(400)[0].diff_kcal).toBe(343); // łapie próg podniesiony do 400
	});

	it('najwyżej 3 wnioski o porach dnia, od najsilniejszego', () => {
		db().exec('DELETE FROM food_logs');
		// równe 56 dni: 2000 kcal w południe i 300 wieczorem; cztery dni tygodnia mają nadwyżkę,
		// każdy w innej porze dnia, więc wszystkie 4 przechodzą progi (z limitem 10 byłoby ich 4)
		const boost: Record<number, [string, number]> = {
			3: ['00:30', 800], // czwartek w nocy
			4: ['16:00', 1200], // piątek po południu
			5: ['20:00', 2000], // sobota wieczorem
			6: ['08:00', 1500] // niedziela rano
		};
		for (let i = 0; i < 56; i++) {
			const date = addDays(LAST, -i);
			eat(date, 2000, '12:30');
			eat(date, 300, '19:55');
			const b = boost[weekdayOf(date)];
			if (b) eat(date, b[1], b[0]);
		}
		const parts = run().conclusions.filter((c) => c.kind === 'weekday_part');
		expect(parts.map((c) => `${c.weekday}:${c.part}`)).toEqual(['5:evening', '6:morning', '4:afternoon']);
		expect(parts[0].diff_kcal).toBeGreaterThan(parts[1].diff_kcal);
		expect(parts[1].diff_kcal).toBeGreaterThan(parts[2].diff_kcal);
	});

	it('wnioski o całych dniach są od najsilniejszego', () => {
		fill(56, (w) => (w === SAT ? 2400 : w === SUN ? 2700 : 2000));
		const whole = run().conclusions.filter((c) => c.kind === 'weekday');
		expect(whole.map((c) => c.weekday)).toEqual([SUN, SAT]);
		expect(whole[0].diff_kcal).toBeGreaterThan(whole[1].diff_kcal);
	});

	it('dzień z 90% kcal z godziną wchodzi na oś pór, 89% już nie', () => {
		eat('2026-12-19', 900, '12:30'); // sobota: dokładnie 90% z godziną
		eat('2026-12-19', 100, null);
		eat('2026-12-18', 890, '12:30'); // piątek: 89%
		eat('2026-12-18', 110, null);
		const p = run();
		expect(p.time_of_day).toMatchObject({ days: 1, skipped_days: 1 });
		expect(cell(p, SAT, 'midday').average_kcal).toBe(900);
		expect(cell(p, 4, 'midday').average_kcal).toBeNull();
	});
});

describe('time_of_day.enough_data', () => {
	it('same równe dni, ale godziny tylko w 10 dniach: całych dni ocena jest, pór jeszcze nie', () => {
		fill(10, () => 2000);
		for (let i = 10; i < 60; i++) eat(addDays(LAST, -i), 2000, null);
		const p = run();
		expect(p.enough_data).toBe(true);
		expect(p.time_of_day).toMatchObject({ days: 10, enough_data: false });
		expect(p.conclusions).toEqual([]);
	});

	it('brak godzin w ogóle i cztery dni jednego tygodnia', () => {
		fill(28, () => 2000, null);
		expect(run().time_of_day.enough_data).toBe(false);

		db().exec('DELETE FROM food_logs');
		fill(28, () => 2000);
		const p = run();
		expect(p.time_of_day.days).toBe(28);
		expect(p.time_of_day.enough_data).toBe(true);
	});

	it('4 soboty z godzinami przy mniej niż 21 dniach z godzinami to jeszcze za mało', () => {
		// same soboty mają dość dni (ich komórki mają enough_data), ale łącznie dni z godzinami jest 8
		for (let i = 0; i < 35; i++) {
			const date = addDays(LAST, -i);
			if (i < 8 || weekdayOf(date) === SAT) eat(date, 2000);
		}
		const p = run();
		expect(p.time_of_day.days).toBeLessThan(MIN_LOGGED_DAYS);
		expect(p.weekdays[SAT].enough_data).toBe(true);
		expect(p.time_of_day.cells.some((c) => c.enough_data)).toBe(true);
		expect(p.time_of_day.enough_data).toBe(false);
	});

	it('dość dni z godzinami, ale żaden dzień tygodnia nie ma ich 4', () => {
		// 21 dni z godzinami, po 3 każdy dzień tygodnia
		fill(21, () => 2000);
		const p = run();
		expect(p.time_of_day.days).toBe(21);
		expect(p.time_of_day.enough_data).toBe(false);
	});
});

describe('strefa czasowa Europe/Warsaw', () => {
	it('dzień zamyka się o północy w Warszawie, nie w UTC', () => {
		eat('2026-12-19', 2000, '23:30');
		// zima, UTC+1: 22:59Z to jeszcze sobota, 23:00Z to już niedziela
		expect(run(90, new Date('2026-12-19T22:59:00Z')).logged_days).toBe(0);
		const p = run(90, new Date('2026-12-19T23:00:00Z'));
		expect(p.window.to).toBe('2026-12-19');
		expect(cell(p, SAT, 'evening').average_kcal).toBe(2000);
		expect(cell(p, SUN, 'night').average_kcal).toBeNull();
	});

	it('latem przesunięcie wynosi dwie godziny', () => {
		expect(run(90, new Date('2027-07-10T21:59:00Z')).window.to).toBe('2027-07-09');
		expect(run(90, new Date('2027-07-10T22:00:00Z')).window.to).toBe('2027-07-10');
	});

	it('okno obejmuje dokładnie `days` zamkniętych dni', () => {
		eat('2026-12-24', 5000); // dziś, dzień trwa
		eat(LAST, 2000);
		eat(addDays(LAST, -89), 2000);
		eat(addDays(LAST, -90), 2000);
		const p = run();
		expect(p.window).toEqual({ from: addDays(LAST, -89), to: LAST, days: 90 });
		expect(p.logged_days).toBe(2);
	});
});

it('/api/insights zawiera wzorce z co najmniej 90 dni', () => {
	expect(insights(USER, 30).weekday_patterns.window.days).toBe(90);
	expect(insights(USER, 365).weekday_patterns.window.days).toBe(365);
	expect(insights(USER).weekday_patterns.time_of_day.cells).toHaveLength(35);
});
