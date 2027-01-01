import { addDays, db } from './db';

/** Dane strony „Ruch i sen”: rozkłady dobowe, taśma doby, sen, bilans energii i historia od początku konta Google Fit. */
export type TapeKind = 'walk' | 'sport' | 'vehicle' | 'sleep';
export interface TapeSpan {
	kind: TapeKind;
	/** minuty od północy w Warszawie */
	from: number;
	to: number;
	name: string;
}
export interface TapeDay {
	date: string;
	steps: number;
	spans: TapeSpan[];
	meals: { at: number; kcal: number; name: string }[];
}
export interface Ridge {
	key: string;
	days: number;
	hours: number[];
}
export interface Night {
	date: string;
	/** minuty względem północy dnia pobudki; ujemne = zasypianie przed północą */
	from: number;
	to: number;
	/** sen w minutach */
	asleep: number;
}
export interface EnergyPoint {
	date: string;
	eaten: number;
	base: number;
	move: number;
}
export interface WeighIn {
	date: string;
	at: number;
	kg: number;
}

const FMT = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** Chwila → data i minuta doby w Warszawie. */
export function local(ms: number): { date: string; min: number } {
	const p: Record<string, string> = {};
	for (const { type, value } of FMT.formatToParts(new Date(ms))) p[type] = value;
	return { date: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute) };
}

/** Dzieli odcinek czasu na doby, żeby sen i nocne powroty trafiły do właściwych wierszy. */
export function splitDays(startMs: number, endMs: number): { date: string; from: number; to: number }[] {
	const a = local(startMs);
	const b = local(endMs);
	if (b.date < a.date || (a.date === b.date && b.min <= a.min)) return [];
	if (a.date === b.date) return [{ date: a.date, from: a.min, to: b.min }];
	const out = [{ date: a.date, from: a.min, to: 1440 }];
	for (let d = addDays(a.date, 1); d < b.date; d = addDays(d, 1)) out.push({ date: d, from: 0, to: 1440 });
	if (b.min > 0) out.push({ date: b.date, from: 0, to: b.min });
	return out;
}

/** Wartość kwantyla `q` (0–1) z interpolacją; tablica musi być posortowana rosnąco. */
export function quantile(sorted: number[], q: number): number {
	if (!sorted.length) return 0;
	const at = (sorted.length - 1) * q;
	const lo = Math.floor(at);
	return sorted[lo] + ((sorted[lo + 1] ?? sorted[lo]) - sorted[lo]) * (at - lo);
}

const weekday = (date: string) => (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
const nsToMs = (ns: string) => Number(BigInt(ns) / 1_000_000n);
const first = (json: string) => {
	const v = (JSON.parse(json) as { intVal?: number; fpVal?: number }[])[0];
	return v?.fpVal ?? v?.intVal ?? null;
};
const SPORT = new Set([1, 8]);
const TAPE_DAYS = 90;

export function activityStory(userId: number, today: string, days: number) {
	const d = db();
	const all = <T>(sql: string, ...args: (string | number)[]) => d.prepare(sql).all(userId, ...args) as unknown as T[];
	const from = days ? addDays(today, -(days - 1)) : '2000-01-01';

	// --- kroki godzina po godzinie
	const byDay = new Map<string, number[]>();
	for (const r of all<{ date: string; hour: number; steps: number }>('SELECT date, hour, steps FROM fitness_hourly WHERE user_id = ? AND date BETWEEN ? AND ?', from, today)) {
		let h = byDay.get(r.date);
		if (!h) byDay.set(r.date, (h = Array(24).fill(0)));
		h[r.hour] = r.steps;
	}
	const mean = (rows: number[][]) => Array.from({ length: 24 }, (_, h) => Math.round(rows.reduce((s, r) => s + r[h], 0) / Math.max(1, rows.length)));
	// dzisiejszy dzień jest niepełny — zaniżałby średnie
	const full = [...byDay].filter(([date]) => date !== today).sort(([a], [b]) => (a < b ? -1 : 1));
	const week = Array.from({ length: 7 }, (_, w) => {
		const rows = full.filter(([date]) => weekday(date) === w).map(([, h]) => h);
		return { days: rows.length, hours: mean(rows) };
	});
	const groups = new Map<string, number[][]>();
	for (const [date, h] of full) {
		const key = date.slice(0, days ? 7 : 4);
		groups.set(key, [...(groups.get(key) ?? []), h]);
	}
	const ridges: Ridge[] = [...groups].filter(([, rows]) => rows.length >= 5).map(([key, rows]) => ({ key, days: rows.length, hours: mean(rows) }));

	// --- wyścig dnia: suma kroków narastająco
	const cumulate = (h: number[]) => h.reduce<number[]>((acc, v) => [...acc, acc[acc.length - 1] + v], [0]);
	const runs = full.map(([date, h]) => ({ date, line: cumulate(h) }));
	const bands = Array.from({ length: 25 }, (_, h) => {
		const xs = runs.map((r) => r.line[h]).sort((a, b) => a - b);
		return [0.1, 0.25, 0.5, 0.75, 0.9].map((q) => Math.round(quantile(xs, q)));
	});
	const best = runs.reduce<(typeof runs)[number] | null>((a, r) => (!a || r.line[24] > a.line[24] ? r : a), null);
	const todayHours = byDay.get(today);
	const race = { days: runs.length, bands, best, today: todayHours ? cumulate(todayHours) : null };

	// --- taśma doby
	const tapeFrom = addDays(today, -(Math.min(days || TAPE_DAYS, TAPE_DAYS) - 1));
	const daily = new Map(all<{ date: string; steps: number | null }>('SELECT date, steps FROM fitness_daily WHERE user_id = ? AND date BETWEEN ? AND ?', tapeFrom, today).map((r) => [r.date, r.steps ?? 0]));
	const tape = new Map<string, TapeDay>();
	for (let date = tapeFrom; date <= today; date = addDays(date, 1)) tape.set(date, { date, steps: daily.get(date) ?? 0, spans: [], meals: [] });
	const put = (kind: TapeKind, name: string, a: number, b: number) => {
		for (const s of splitDays(a, b)) tape.get(s.date)?.spans.push({ kind, name, from: s.from, to: s.to });
	};
	const walks: [number, number][] = [];
	const hoursOf = { walk: 0, sport: 0, vehicle: 0 };
	for (const r of all<{ start_ns: string; end_ns: string; value_json: string }>(
		"SELECT start_ns, end_ns, value_json FROM fitness_points WHERE user_id = ? AND data_type = 'com.google.activity.segment' AND date BETWEEN ? AND ? ORDER BY start_ns",
		tapeFrom,
		today
	)) {
		const type = first(r.value_json);
		if (type == null) continue;
		const [a, b] = [nsToMs(r.start_ns), nsToMs(r.end_ns)];
		const kind = type === 7 ? 'walk' : type === 0 ? 'vehicle' : SPORT.has(type) ? 'sport' : null;
		if (!kind || b <= a) continue;
		if (kind === 'walk') walks.push([a, b]);
		hoursOf[kind] += (b - a) / 3_600_000;
		put(kind, kind === 'walk' ? 'Chodzenie' : kind === 'vehicle' ? 'W pojeździe' : type === 1 ? 'Rower' : 'Bieganie', a, b);
	}
	const sessions = all<{ date: string; kind: string; activity_type: number; activity_name: string; start_at: string; end_at: string; duration_min: number }>(
		'SELECT date, kind, activity_type, activity_name, start_at, end_at, duration_min FROM fitness_sessions WHERE user_id = ? ORDER BY start_at'
	);
	for (const s of sessions) if (s.date >= tapeFrom) put(s.kind === 'sleep' ? 'sleep' : 'sport', s.activity_name, Date.parse(s.start_at), Date.parse(s.end_at));
	for (const m of all<{ date: string; eaten_time: string; calories: number | null; name: string }>(
		'SELECT date, eaten_time, calories, name FROM food_logs WHERE user_id = ? AND deleted = 0 AND eaten_time IS NOT NULL AND date BETWEEN ? AND ?',
		tapeFrom,
		today
	)) {
		const [h, min] = m.eaten_time.split(':').map(Number);
		tape.get(m.date)?.meals.push({ at: h * 60 + min, kcal: Math.round(m.calories ?? 0), name: m.name });
	}

	// --- tempo chodzenia: prędkość tylko z odcinków rozpoznanych jako chód
	const pace = Array<number>(18).fill(0);
	let w = 0;
	for (const r of all<{ start_ns: string; value_json: string }>(
		"SELECT start_ns, value_json FROM fitness_points WHERE user_id = ? AND data_type = 'com.google.speed' AND date BETWEEN ? AND ? ORDER BY start_ns",
		tapeFrom,
		today
	)) {
		const ms = nsToMs(r.start_ns);
		while (w < walks.length && walks[w][1] < ms) w++;
		if (w >= walks.length || ms < walks[w][0]) continue;
		const bin = Math.floor(((first(r.value_json) ?? 0) * 3.6) / 0.5);
		if (bin >= 1 && bin < pace.length) pace[bin]++;
	}

	// --- sen: scalamy odcinki jednej nocy; drzemki w dzień pomijamy
	const byNight = new Map<string, Night>();
	for (const s of sessions) {
		if (s.kind !== 'sleep') continue;
		const a = local(Date.parse(s.start_at));
		const b = local(Date.parse(s.end_at));
		const start = a.date === b.date ? a.min : a.min - 1440;
		if (start >= 600 || b.min > 960 || s.duration_min < 20) continue;
		const n = byNight.get(b.date);
		// nakładające się zapisy z dwóch aplikacji nie mogą podwoić snu
		if (n) {
			const added = Math.max(0, n.from - start) + Math.max(0, b.min - Math.max(n.to, start));
			byNight.set(b.date, { date: b.date, from: Math.min(n.from, start), to: Math.max(n.to, b.min), asleep: n.asleep + Math.min(added, s.duration_min) });
		} else byNight.set(b.date, { date: b.date, from: start, to: b.min, asleep: s.duration_min });
	}
	const nights = [...byNight.values()].filter((n) => n.asleep >= 120).sort((a, b) => (a.date < b.date ? -1 : 1));
	const inRange = nights.filter((n) => n.date >= from);
	const sleep = { recent: inRange.length >= 5, total: nights.length, nights: (inRange.length >= 5 ? inRange : nights.slice(-90)).slice(-365) };

	// --- bilans energii: tylko pełne dni z wpisanym jedzeniem
	const bmr = all<{ date: string; value_json: string }>("SELECT date, value_json FROM fitness_points WHERE user_id = ? AND data_type = 'com.google.calories.bmr' ORDER BY date").map((r) => ({ date: r.date, kcal: first(r.value_json) ?? 0 }));
	const energy: EnergyPoint[] = bmr.length
		? all<{ date: string; eaten: number; burned: number }>(
				`SELECT f.date, f.calories_expended AS burned, (SELECT SUM(calories) FROM food_logs l WHERE l.user_id = f.user_id AND l.date = f.date AND l.deleted = 0) AS eaten
         FROM fitness_daily f WHERE f.user_id = ? AND f.date BETWEEN ? AND ? AND f.calories_expended IS NOT NULL ORDER BY f.date`,
				from,
				addDays(today, -1)
			)
				.filter((r) => r.eaten > 0)
				.map((r) => {
					const rest = (bmr.findLast((b) => b.date <= r.date) ?? bmr[0]).kcal;
					const base = Math.min(rest, r.burned);
					return { date: r.date, eaten: Math.round(r.eaten), base: Math.round(base), move: Math.round(r.burned - base) };
				})
		: [];

	// --- wszystkie ważenia z godziną
	const weighIns: WeighIn[] = all<{ end_ns: string; value_json: string }>("SELECT end_ns, value_json FROM fitness_points WHERE user_id = ? AND data_type = 'com.google.weight' ORDER BY end_ns")
		.map((r) => {
			const at = local(nsToMs(r.end_ns));
			return { date: at.date, at: at.min, kg: Math.round((first(r.value_json) ?? 0) * 10) / 10 };
		})
		.filter((r) => r.kg > 20 && r.date >= from);

	const workouts = new Map<string, { month: string; name: string; n: number; min: number }>();
	for (const s of sessions) {
		if (s.kind === 'sleep') continue;
		const key = `${s.date.slice(0, 7)}|${s.activity_name}`;
		const o = workouts.get(key) ?? { month: s.date.slice(0, 7), name: s.activity_name, n: 0, min: 0 };
		workouts.set(key, { ...o, n: o.n + 1, min: o.min + s.duration_min });
	}

	return {
		week,
		ridges,
		race,
		tape: [...tape.values()].reverse(),
		tapeDays: tape.size,
		hoursOf,
		pace,
		sleep,
		energy,
		weighIns,
		workouts: [...workouts.values()],
		years: all<{ date: string; steps: number }>('SELECT date, steps FROM fitness_daily WHERE user_id = ? AND steps > 0 ORDER BY date')
	};
}
export type ActivityStory = ReturnType<typeof activityStory>;
