import type { FitJob } from '../fitJob';
import { createHash, randomBytes } from 'node:crypto';
import type { Cookies } from '@sveltejs/kit';
import { AuthError, googleOAuthConfig, redirectUri, STATE_COOKIE } from './auth';
import { addDays, db, fitnessPointTypes, localDate, upsertFitnessDaily, upsertFitnessHourly, upsertFitnessPoints, upsertFitnessSession, upsertFitWeight, type FitnessDaily, type FitnessSession } from './db';
import type { FitnessPoint } from './fitnessPoints';
import { warsawMidnightMs } from './warsaw';
import { log } from './log';

export const GOOGLE_FIT_SCOPES = [
	'https://www.googleapis.com/auth/fitness.body.read',
	'https://www.googleapis.com/auth/fitness.activity.read',
	'https://www.googleapis.com/auth/fitness.sleep.read',
	'https://www.googleapis.com/auth/fitness.heart_rate.read',
	'https://www.googleapis.com/auth/fitness.oxygen_saturation.read',
	'https://www.googleapis.com/auth/fitness.blood_pressure.read',
	'https://www.googleapis.com/auth/fitness.body_temperature.read',
	'https://www.googleapis.com/auth/fitness.location.read',
	'https://www.googleapis.com/auth/fitness.nutrition.read'
] as const;

export const GOOGLE_FIT_SCOPE = GOOGLE_FIT_SCOPES[0];
const MERGE_WEIGHT_SOURCE = 'derived:com.google.weight:com.google.android.gms:merge_weight';
const SYNC_INTERVAL_MS = 60 * 60 * 1000;
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const HISTORY_FROM = '2014-10-01'; // start Google Fit
const RAW_CHUNK_MS = 182 * DAY_MS;
const CHUNK_DAYS = 89; // Google Fit dataset:aggregate ma limit ~90 dni na jedno zapytanie

export interface GoogleFitStatus {
	/** Ostatnie pobieranie uruchomione przez użytkownika (w pamięci procesu). */
	job: FitJob | null;
	connected: boolean;
	connected_at: string | null;
	last_sync_at: string | null;
	last_error: string | null;
	scopes: string[];
	needs_upgrade: boolean;
	counts: { weights: number; days: number; sessions: number; points: number };
}

export interface SyncSummary {
	synced: number;
	weights: number;
	days: number;
	sessions: number;
	points: number;
	types: string[];
}

interface FitTokenRow {
	user_id: number;
	refresh_token: string;
	access_token: string | null;
	expires_at: number | null;
	scopes: string | null;
	last_sync_at: string | null;
	last_error: string | null;
	connected_at: string;
}

const token = () => randomBytes(32).toString('base64url');
const r1 = (v: number) => Math.round(v * 10) / 10;

/** Najpopularniejsze typy aktywności Google Fit → czytelne nazwy po polsku. */
const ACTIVITY_NAMES: Record<number, string> = {
	0: 'W pojeździe',
	1: 'Rower',
	4: 'Inna aktywność',
	7: 'Chodzenie',
	8: 'Bieganie',
	9: 'Aerobik',
	10: 'Badminton',
	12: 'Koszykówka',
	15: 'Rower górski',
	16: 'Rower szosowy',
	17: 'Spinning',
	18: 'Rower stacjonarny',
	20: 'Boks',
	21: 'Kalistenika',
	22: 'Trening obwodowy',
	24: 'Taniec',
	25: 'Orbitrek',
	29: 'Piłka nożna',
	33: 'Gimnastyka',
	35: 'Wędrówka',
	39: 'Skakanka',
	41: 'Kettlebell',
	44: 'Sztuki walki',
	45: 'Medytacja',
	49: 'Pilates',
	52: 'Wspinaczka',
	53: 'Wioślarstwo',
	54: 'Ergometr wioślarski',
	56: 'Trucht',
	57: 'Bieganie po piasku',
	58: 'Bieżnia',
	64: 'Rolki',
	65: 'Narty',
	72: 'Sen',
	73: 'Snowboard',
	76: 'Squash',
	77: 'Schody',
	78: 'Stepper',
	80: 'Trening siłowy',
	82: 'Pływanie',
	83: 'Basen',
	84: 'Pływanie w wodach otwartych',
	85: 'Tenis stołowy',
	87: 'Tenis',
	88: 'Bieżnia',
	89: 'Siatkówka',
	93: 'Spacer fitness',
	94: 'Nordic walking',
	97: 'Podnoszenie ciężarów',
	100: 'Joga',
	101: 'Zumba',
	108: 'Inny trening',
	113: 'Crossfit',
	114: 'HIIT',
	115: 'Trening interwałowy'
};

export const activityName = (type: number) => ACTIVITY_NAMES[type] ?? `Aktywność #${type}`;

/** Status połączenia Google Fit i liczba zebranych rekordów dla ustawień. */
export function googleFitStatus(userId: number): GoogleFitStatus {
	const d = db();
	const row = d
		.prepare('SELECT connected_at, last_sync_at, last_error, scopes FROM google_fit_tokens WHERE user_id = ?')
		.get(userId) as { connected_at: string; last_sync_at: string | null; last_error: string | null; scopes: string | null } | undefined;
	const weights = (d.prepare('SELECT COUNT(*) AS n FROM weights WHERE user_id = ? AND COALESCE(deleted, 0) = 0 AND weight IS NOT NULL').get(userId) as { n: number }).n;
	const days = (d.prepare('SELECT COUNT(*) AS n FROM fitness_daily WHERE user_id = ?').get(userId) as { n: number }).n;
	const sessions = (d.prepare('SELECT COUNT(*) AS n FROM fitness_sessions WHERE user_id = ?').get(userId) as { n: number }).n;
	const points = fitnessPointTypes(userId).reduce((s, t) => s + t.count, 0);
	if (!row) {
		return { job: jobs.get(userId) ?? null, connected: false, connected_at: null, last_sync_at: null, last_error: null, scopes: [], needs_upgrade: false, counts: { weights, days, sessions, points } };
	}
	const scopes = (row.scopes ?? GOOGLE_FIT_SCOPE).split(/\s+/).filter(Boolean);
	const needs_upgrade = GOOGLE_FIT_SCOPES.some((s) => !scopes.includes(s));
	return {
		job: jobs.get(userId) ?? null,
		connected: true,
		connected_at: row.connected_at,
		last_sync_at: row.last_sync_at,
		last_error: row.last_error,
		scopes,
		needs_upgrade,
		counts: { weights, days, sessions, points }
	};
}

/**
 * Adres zgody Google na odczyt wszystkich danych z Google Fit (incremental OAuth).
 * Korzysta z tego samego /auth/google/callback co logowanie — bez zmian Redirect URIs w GCP.
 */
export function googleFitAuthUrl(cookies: Cookies, origin: string, userId: number, email?: string): string {
	const { id } = googleOAuthConfig();
	const state = token();
	const verifier = token();
	const challenge = createHash('sha256').update(verifier).digest('base64url');
	cookies.set(STATE_COOKIE, JSON.stringify({ state, verifier, purpose: 'fit', userId, returnTo: '/settings' }), {
		path: '/auth',
		httpOnly: true,
		sameSite: 'lax',
		maxAge: 600
	});
	const q = new URLSearchParams({
		client_id: id,
		redirect_uri: redirectUri(origin),
		response_type: 'code',
		scope: GOOGLE_FIT_SCOPES.join(' '),
		access_type: 'offline',
		include_granted_scopes: 'true',
		prompt: 'consent',
		state,
		code_challenge: challenge,
		code_challenge_method: 'S256',
		...(email ? { login_hint: email } : {})
	});
	return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

/** Wymienia code z Google Fit na tokeny i zapisuje je wraz z przyznanymi zakresami. */
export async function finishGoogleFitConnect(
	cookies: Cookies,
	origin: string,
	params: URLSearchParams,
	userId: number
): Promise<void> {
	const raw = cookies.get(STATE_COOKIE);
	cookies.delete(STATE_COOKIE, { path: '/auth' });
	if (params.get('error')) throw new AuthError(`Google Fit: ${params.get('error')}`);
	let saved: { state?: string; verifier?: string; purpose?: string; userId?: number };
	try {
		saved = JSON.parse(raw ?? '');
	} catch {
		throw new AuthError('Sesja połączenia z Google Fit wygasła — spróbuj ponownie.');
	}
	const code = params.get('code');
	if (!code || saved.purpose !== 'fit' || saved.state !== params.get('state') || saved.userId !== userId || !saved.verifier) {
		throw new AuthError('Nieprawidłowy stan połączenia z Google Fit.');
	}

	const { id, secret } = googleOAuthConfig();
	const res = await fetch('https://oauth2.googleapis.com/token', {
		method: 'POST',
		headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams({
			code,
			client_id: id,
			client_secret: secret,
			redirect_uri: redirectUri(origin),
			grant_type: 'authorization_code',
			code_verifier: saved.verifier
		}),
		signal: AbortSignal.timeout(15_000)
	});
	const tok = (await res.json()) as {
		access_token?: string;
		refresh_token?: string;
		expires_in?: number;
		scope?: string;
		error?: string;
	};
	if (!res.ok || !tok.access_token) {
		log('warn', 'google_fit_token_failed', { source: 'google_fit', user_id: userId, status: res.status, error: tok.error });
		throw new AuthError('Google odrzucił połączenie z Google Fit.');
	}
	const granted = (tok.scope ?? '').split(/\s+/).filter((s) => s.startsWith('https://www.googleapis.com/auth/fitness.'));
	if (!granted.length) {
		throw new AuthError('Nie przyznano żadnego uprawnienia Google Fit.');
	}

	const existing = db().prepare('SELECT refresh_token FROM google_fit_tokens WHERE user_id = ?').get(userId) as { refresh_token: string } | undefined;
	const refreshToken = tok.refresh_token || existing?.refresh_token;
	if (!refreshToken) {
		throw new AuthError('Google nie zwrócił tokenu odświeżania — spróbuj połączyć ponownie.');
	}
	const expiresAt = Date.now() + Math.max(60, (tok.expires_in ?? 3600) - 60) * 1000;
	const now = new Date().toISOString();
	db()
		.prepare(
			`INSERT INTO google_fit_tokens (user_id, refresh_token, access_token, expires_at, scopes, last_error, connected_at)
       VALUES (?, ?, ?, ?, ?, NULL, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         refresh_token = excluded.refresh_token,
         access_token = excluded.access_token,
         expires_at = excluded.expires_at,
         scopes = excluded.scopes,
         last_error = NULL`
		)
		.run(userId, refreshToken, tok.access_token, expiresAt, granted.join(' '), now);
	log('info', 'google_fit_connected', { source: 'google_fit', user_id: userId, scopes: granted.length });
}

/** Zwraca świeży access_token, odświeżając go przez refresh_token gdy wygasł. */
async function freshAccessToken(row: FitTokenRow): Promise<string> {
	if (row.access_token && row.expires_at && row.expires_at > Date.now() + 30_000) return row.access_token;
	const { id, secret } = googleOAuthConfig();
	const res = await fetch('https://oauth2.googleapis.com/token', {
		method: 'POST',
		headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams({
			client_id: id,
			client_secret: secret,
			refresh_token: row.refresh_token,
			grant_type: 'refresh_token'
		}),
		signal: AbortSignal.timeout(15_000)
	});
	const tok = (await res.json()) as { access_token?: string; expires_in?: number; error?: string };
	if (!res.ok || !tok.access_token) {
		const expired = tok.error === 'invalid_grant';
		const msg = expired ? 'Połączenie z Google Fit wygasło — połącz ponownie.' : 'Nie udało się odświeżyć dostępu do Google Fit.';
		db().prepare('UPDATE google_fit_tokens SET last_error = ? WHERE user_id = ?').run(msg, row.user_id);
		log('warn', 'google_fit_refresh_failed', { source: 'google_fit', user_id: row.user_id, error: tok.error });
		throw new Error(msg);
	}
	const expiresAt = Date.now() + Math.max(60, (tok.expires_in ?? 3600) - 60) * 1000;
	db().prepare('UPDATE google_fit_tokens SET access_token = ?, expires_at = ? WHERE user_id = ?').run(tok.access_token, expiresAt, row.user_id);
	return tok.access_token;
}

const dateWarsaw = (ms: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw' }).format(new Date(ms));

/**
 * Dzieli okres na paczki do dataset:aggregate. Kubełki Google mają stałe 24 h, więc dzień zmiany czasu (23 lub 25 h)
 * dostaje osobną paczkę — inaczej wszystkie następne dni byłyby przesunięte o godzinę.
 */
export function dayChunks(from: string, endMs: number): [number, number][] {
	const out: [number, number][] = [];
	let start = warsawMidnightMs(from);
	let days = 0;
	for (let date = from, a = start; a < endMs; ) {
		const b = warsawMidnightMs(addDays(date, 1));
		const odd = b - a !== DAY_MS;
		if (days && (odd || days === CHUNK_DAYS)) {
			out.push([start, a]);
			[start, days] = [a, 0];
		}
		days++;
		if (odd) {
			out.push([a, Math.min(b, endMs)]);
			[start, days] = [b, 0];
		}
		date = addDays(date, 1);
		a = b;
	}
	if (days) out.push([start, endMs]);
	return out;
}

interface FitValue {
	intVal?: number;
	fpVal?: number;
}
interface FitPoint {
	dataTypeName?: string;
	endTimeNanos?: string;
	startTimeNanos?: string;
	value?: FitValue[];
}
interface FitBucket {
	startTimeMillis?: string;
	endTimeMillis?: string;
	dataset?: { dataSourceId?: string; point?: FitPoint[] }[];
}

/** Wyciąga dzienną wagę (najnowszy pomiar z każdego dnia w strefie Europe/Warsaw, 20–400 kg). */
export function extractDailyWeights(points: FitPoint[]): Map<string, number> {
	const byDay = new Map<string, { ns: bigint; kg: number }>();
	for (const p of points) {
		const raw = p.value?.[0]?.fpVal;
		if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 20 || raw > 400) continue;
		const nsStr = p.endTimeNanos ?? p.startTimeNanos;
		if (!nsStr || !/^\d+$/.test(nsStr)) continue;
		const ns = BigInt(nsStr);
		const ms = Number(ns / 1_000_000n);
		if (!Number.isFinite(ms) || ms <= 0) continue;
		const day = dateWarsaw(ms);
		const prev = byDay.get(day);
		if (!prev || ns >= prev.ns) {
			byDay.set(day, { ns, kg: r1(raw) });
		}
	}
	return new Map([...byDay.entries()].map(([d, v]) => [d, v.kg]));
}

interface FitDataSource {
	dataStreamId?: string;
	dataType?: { name?: string };
}

/** Wykrywa wszystkie źródła danych obecne na koncie użytkownika (unika 400 i pozwala pobrać surowe punkty). */
async function discoverDataSources(accessToken: string): Promise<{ types: Set<string>; streamsByType: Map<string, string[]> }> {
	const res = await fetch('https://www.googleapis.com/fitness/v1/users/me/dataSources', {
		headers: { Authorization: `Bearer ${accessToken}` },
		signal: AbortSignal.timeout(15_000)
	});
	const types = new Set<string>();
	const streamsByType = new Map<string, string[]>();
	if (!res.ok) {
		types.add('com.google.weight');
		return { types, streamsByType };
	}
	const j = (await res.json()) as { dataSource?: FitDataSource[] };
	for (const s of j.dataSource ?? []) {
		const dt = s.dataType?.name;
		const id = s.dataStreamId;
		if (!dt) continue;
		types.add(dt);
		if (id) {
			const list = streamsByType.get(dt) ?? [];
			list.push(id);
			streamsByType.set(dt, list);
		}
	}
	return { types, streamsByType };
}

/** Dla danego typu wybiera kanoniczny strumień `merge_*`/`estimated_steps` (jeśli istnieje), albo wszystkie surowe strumienie. */
function pickRawStreams(dataType: string, streams: string[]): string[] {
	const merged = streams.filter((id) => id.startsWith(`derived:${dataType}:com.google.android.gms:merge_`) || id === `derived:${dataType}:com.google.android.gms:estimated_steps`);
	return merged.length ? merged : streams;
}

/** Google czasem odmawia na chwilę (429, 5xx, zerwane połączenie); wtedy próbujemy ponownie coraz rzadziej. */
async function fetchPatiently(url: string, accessToken: string): Promise<Response> {
	for (let attempt = 0; ; attempt++) {
		let res: Response | null = null;
		try {
			res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(30_000) });
		} catch (err) {
			if (attempt >= 5) throw err;
		}
		if (res?.ok) return res;
		if (res && ((res.status !== 429 && res.status < 500) || attempt >= 5)) throw new Error(`Google Fit API (${res.status})`);
		await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
	}
}

/** Wszystkie surowe pomiary jednego strumienia; zapisuje każdą stronę od razu, żeby nie trzymać całości w pamięci. */
async function saveRawStream(userId: number, accessToken: string, streamId: string, dataType: string, startMs: number, endMs: number): Promise<number> {
	const range = `${BigInt(startMs) * 1_000_000n}-${BigInt(endMs) * 1_000_000n}`;
	let saved = 0;
	let pageToken = '';
	do {
		const q = new URLSearchParams({ limit: '5000', ...(pageToken ? { pageToken } : {}) });
		const res = await fetchPatiently(`https://www.googleapis.com/fitness/v1/users/me/dataSources/${encodeURIComponent(streamId)}/datasets/${range}?${q}`, accessToken);
		const body = (await res.json()) as { point?: FitPoint[]; nextPageToken?: string };
		const page: FitnessPoint[] = [];
		for (const p of body.point ?? []) {
			const start_ns = p.startTimeNanos ?? p.endTimeNanos;
			const end_ns = p.endTimeNanos ?? p.startTimeNanos;
			if (!start_ns || !end_ns || !/^\d+$/.test(start_ns) || !/^\d+$/.test(end_ns) || end_ns === '0') continue;
			page.push({ data_type: p.dataTypeName || dataType, data_source: streamId, start_ns, end_ns, value: p.value ?? [] });
		}
		saved += upsertFitnessPoints(userId, page);
		if (body.nextPageToken === pageToken) break;
		pageToken = body.nextPageToken ?? '';
	} while (pageToken);
	return saved;
}

async function fetchAggregate(accessToken: string, dataTypes: string[], startMs: number, endMs: number, bucketMs = DAY_MS): Promise<FitBucket[] | null> {
	const res = await fetch('https://www.googleapis.com/fitness/v1/users/me/dataset:aggregate', {
		method: 'POST',
		headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
		body: JSON.stringify({
			aggregateBy: dataTypes.map((dataTypeName) => ({ dataTypeName })),
			bucketByTime: { durationMillis: bucketMs },
			startTimeMillis: startMs,
			endTimeMillis: endMs
		}),
		signal: AbortSignal.timeout(20_000)
	});
	if (!res.ok) return null;
	const j = (await res.json()) as { bucket?: FitBucket[] };
	return j.bucket ?? [];
}

/** Parsuje kubełki dataset:aggregate do dziennego patcha `fitness_daily`. */
export function parseAggregateBuckets(buckets: FitBucket[]): Map<string, Partial<Omit<FitnessDaily, 'date'>>> {
	const out = new Map<string, Partial<Omit<FitnessDaily, 'date'>>>();
	const num = (v?: FitValue) => (typeof v?.fpVal === 'number' && Number.isFinite(v.fpVal) ? v.fpVal : typeof v?.intVal === 'number' && Number.isFinite(v.intVal) ? v.intVal : null);

	for (const b of buckets) {
		const startMs = Number(b.startTimeMillis);
		const endMs = Number(b.endTimeMillis);
		if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) continue;
		// środek kubełka wyznacza dzień w Europe/Warsaw nawet przy zmianie czasu lato/zima
		const day = dateWarsaw(Math.round((startMs + endMs) / 2));
		const patch: Partial<Omit<FitnessDaily, 'date'>> = out.get(day) ?? {};
		let any = false;

		for (const ds of b.dataset ?? []) {
			for (const p of ds.point ?? []) {
				const type = p.dataTypeName ?? '';
				const v0 = num(p.value?.[0]);
				const v1 = num(p.value?.[1]);
				const v2 = num(p.value?.[2]);
				const v3 = num(p.value?.[3]);

				if (type === 'com.google.step_count.delta' && v0 != null && v0 >= 0 && v0 < 300_000) {
					patch.steps = Math.round((patch.steps ?? 0) + v0);
					any = true;
				} else if (type === 'com.google.calories.expended' && v0 != null && v0 >= 0 && v0 < 30_000) {
					patch.calories_expended = r1((patch.calories_expended ?? 0) + v0);
					any = true;
				} else if (type === 'com.google.distance.delta' && v0 != null && v0 >= 0 && v0 < 500_000) {
					patch.distance_m = r1((patch.distance_m ?? 0) + v0);
					any = true;
				} else if (type === 'com.google.active_minutes' && v0 != null && v0 >= 0 && v0 <= 1440) {
					patch.active_minutes = Math.round((patch.active_minutes ?? 0) + v0);
					any = true;
				} else if (type === 'com.google.heart_minutes.summary' || type === 'com.google.heart_minutes') {
					if (v0 != null && v0 >= 0 && v0 < 10_000) {
						patch.heart_points = r1((patch.heart_points ?? 0) + v0);
						any = true;
					}
				} else if ((type === 'com.google.body.fat.percentage.summary' || type === 'com.google.body.fat.percentage') && v0 != null && v0 >= 2 && v0 <= 75) {
					patch.body_fat_pct = r1(v0);
					any = true;
				} else if ((type === 'com.google.height.summary' || type === 'com.google.height') && v0 != null && v0 > 0.5 && v0 < 2.6) {
					patch.height_cm = Math.round(v0 * 200) / 2;
					any = true;
				} else if (type === 'com.google.heart_rate.summary' && v0 != null && v0 >= 25 && v0 <= 240) {
					patch.hr_avg = r1(v0);
					if (v1 != null && v1 >= 25 && v1 <= 240) patch.hr_max = r1(v1);
					if (v2 != null && v2 >= 25 && v2 <= 240) patch.hr_min = r1(v2);
					any = true;
				} else if ((type === 'com.google.oxygen_saturation.summary' || type === 'com.google.oxygen_saturation') && v0 != null && v0 >= 50 && v0 <= 100) {
					patch.spo2_avg = r1(v0);
					any = true;
				} else if (type === 'com.google.blood_pressure.summary' && v0 != null && v3 != null && v0 >= 50 && v0 <= 260 && v3 >= 30 && v3 <= 180) {
					patch.bp_sys = r1(v0);
					patch.bp_dia = r1(v3);
					any = true;
				} else if ((type === 'com.google.body.temperature.summary' || type === 'com.google.body.temperature') && v0 != null && v0 >= 30 && v0 <= 45) {
					patch.temp_c = r1(v0);
					any = true;
				} else if (type === 'com.google.sleep.segment' && v0 != null && [2, 4, 5, 6].includes(Math.round(v0))) {
					const sNs = p.startTimeNanos && /^\d+$/.test(p.startTimeNanos) ? BigInt(p.startTimeNanos) : null;
					const eNs = p.endTimeNanos && /^\d+$/.test(p.endTimeNanos) ? BigInt(p.endTimeNanos) : null;
					if (sNs && eNs && eNs > sNs) {
						const mins = Number((eNs - sNs) / 60_000_000_000n);
						if (mins > 0 && mins <= 1440) {
							const wakeDay = dateWarsaw(Number(eNs / 1_000_000n));
							if (wakeDay === day) {
								patch.sleep_minutes = Math.min(1440, (patch.sleep_minutes ?? 0) + mins);
								any = true;
							} else {
								const target = out.get(wakeDay) ?? {};
								target.sleep_minutes = Math.min(1440, (target.sleep_minutes ?? 0) + mins);
								out.set(wakeDay, target);
							}
						}
					}
				}
			}
		}
		if (any) out.set(day, patch);
	}
	return out;
}

const HOUR_FMT = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Warsaw', hour: '2-digit', hourCycle: 'h23' });

/** Kubełki godzinowe → kroki pod kluczem `data|godzina` (czas warszawski; zdublowana godzina przy zmianie czasu się sumuje). */
export function parseHourlySteps(buckets: FitBucket[]): Map<string, number> {
	const out = new Map<string, number>();
	for (const b of buckets) {
		const ms = Number(b.startTimeMillis);
		if (!Number.isFinite(ms)) continue;
		let steps = 0;
		for (const ds of b.dataset ?? []) for (const p of ds.point ?? []) steps += p.value?.[0]?.intVal ?? 0;
		if (steps <= 0 || steps > 30_000) continue;
		const key = `${dateWarsaw(ms)}|${Number(HOUR_FMT.format(new Date(ms)))}`;
		out.set(key, (out.get(key) ?? 0) + steps);
	}
	return out;
}

const AGGREGATABLE_BY_SCOPE: { scope: string; dataType: string }[] = [
	{ scope: 'fitness.activity.read', dataType: 'com.google.step_count.delta' },
	{ scope: 'fitness.activity.read', dataType: 'com.google.calories.expended' },
	{ scope: 'fitness.activity.read', dataType: 'com.google.active_minutes' },
	{ scope: 'fitness.activity.read', dataType: 'com.google.heart_minutes' },
	{ scope: 'fitness.location.read', dataType: 'com.google.distance.delta' },
	{ scope: 'fitness.body.read', dataType: 'com.google.body.fat.percentage' },
	{ scope: 'fitness.body.read', dataType: 'com.google.height' },
	{ scope: 'fitness.heart_rate.read', dataType: 'com.google.heart_rate.bpm' },
	{ scope: 'fitness.oxygen_saturation.read', dataType: 'com.google.oxygen_saturation' },
	{ scope: 'fitness.blood_pressure.read', dataType: 'com.google.blood_pressure' },
	{ scope: 'fitness.body_temperature.read', dataType: 'com.google.body.temperature' },
	{ scope: 'fitness.sleep.read', dataType: 'com.google.sleep.segment' }
];

async function fetchWeightPoints(accessToken: string, startMs: number, endMs: number): Promise<FitPoint[]> {
	const startNs = `${BigInt(startMs) * 1_000_000n}`;
	const endNs = `${BigInt(endMs) * 1_000_000n}`;
	const rawUrl = `https://www.googleapis.com/fitness/v1/users/me/dataSources/${encodeURIComponent(MERGE_WEIGHT_SOURCE)}/datasets/${startNs}-${endNs}`;
	const res = await fetch(rawUrl, {
		headers: { Authorization: `Bearer ${accessToken}` },
		signal: AbortSignal.timeout(15_000)
	});
	if (res.ok) {
		const body = (await res.json()) as { point?: FitPoint[] };
		if (Array.isArray(body.point) && body.point.length > 0) return body.point;
	} else if (res.status !== 404) {
		const errText = await res.text().catch(() => '');
		throw new Error(`Google Fit API (${res.status}): ${errText.slice(0, 120) || 'błąd odczytu'}`);
	}

	// fallback: zagregowane po wszystkich źródłach wagi
	const buckets = await fetchAggregate(accessToken, ['com.google.weight'], startMs, endMs);
	if (!buckets) return [];
	const points: FitPoint[] = [];
	for (const b of buckets) {
		for (const ds of b.dataset ?? []) {
			for (const p of ds.point ?? []) points.push(p);
		}
	}
	return points;
}

interface RawFitSession {
	id?: string;
	name?: string;
	startTimeMillis?: string;
	endTimeMillis?: string;
	activityType?: number;
}

async function fetchSessions(accessToken: string, startIso: string, endIso: string): Promise<RawFitSession[]> {
	const all: RawFitSession[] = [];
	let pageToken = '';
	for (let page = 0; page < 10; page++) {
		const q = new URLSearchParams({ startTime: startIso, endTime: endIso, includeDeleted: 'false', ...(pageToken ? { pageToken } : {}) });
		const res = await fetch(`https://www.googleapis.com/fitness/v1/users/me/sessions?${q}`, {
			headers: { Authorization: `Bearer ${accessToken}` },
			signal: AbortSignal.timeout(15_000)
		});
		if (!res.ok) break;
		const body = (await res.json()) as { session?: RawFitSession[]; nextPageToken?: string };
		for (const s of body.session ?? []) all.push(s);
		if (!body.nextPageToken || !body.session?.length) break;
		pageToken = body.nextPageToken;
	}
	return all;
}

/** Zapisuje sesję (trening albo sen); null, gdy jest niepełna lub ma nierealny czas. */
function saveSession(userId: number, s: RawFitSession): FitnessSession | null {
	const sMs = Number(s.startTimeMillis);
	const eMs = Number(s.endTimeMillis);
	if (!s.id || !Number.isFinite(sMs) || !Number.isFinite(eMs) || eMs <= sMs) return null;
	const durationMin = Math.round((eMs - sMs) / 60_000);
	if (durationMin <= 0 || durationMin > 1440) return null;
	const actType = typeof s.activityType === 'number' ? s.activityType : 4;
	const kind = actType === 72 ? 'sleep' : 'workout';
	const row: FitnessSession = {
		session_id: s.id,
		// sen przypisujemy do dnia pobudki, trening do dnia startu
		date: dateWarsaw(kind === 'sleep' ? eMs : sMs),
		kind,
		activity_type: actType,
		activity_name: activityName(actType),
		name: s.name?.trim() ? s.name.trim().slice(0, 120) : null,
		start_at: new Date(sMs).toISOString(),
		end_at: new Date(eMs).toISOString(),
		duration_min: durationMin
	};
	upsertFitnessSession(userId, row);
	return row;
}

/**
 * Cała historia konta: kroki godzinowe, sumy dzienne, sesje
 * i wszystkie surowe pomiary. Wagi trafiają do surowych pomiarów, nie do dziennika wagi.
 */
export async function syncGoogleFitHistory(userId: number, onProgress: (share: number) => void = () => {}): Promise<NonNullable<FitJob['history']>> {
	const row = db().prepare('SELECT * FROM google_fit_tokens WHERE user_id = ?').get(userId) as FitTokenRow | undefined;
	if (!row) throw new Error('Google Fit nie jest połączone.');
	const accessToken = await freshAccessToken(row);
	const { types: available, streamsByType } = await discoverDataSources(accessToken);
	const granted = (row.scopes ?? GOOGLE_FIT_SCOPE).split(/\s+/);
	const wanted = AGGREGATABLE_BY_SCOPE.filter((m) => m.dataType !== 'com.google.sleep.segment' && available.has(m.dataType) && granted.some((s) => s.endsWith(`/${m.scope}`))).map((m) => m.dataType);
	const endMs = Date.now();
	const chunks = dayChunks(HISTORY_FROM, endMs);
	const total = { hours: 0, days: 0, sessions: 0, points: 0, failed: 0 };
	const work = async () => {
		for (let c = chunks.pop(); c; c = chunks.pop()) {
			const hourly = await fetchAggregate(accessToken, ['com.google.step_count.delta'], c[0], c[1], HOUR_MS);
			const daily = wanted.length ? await fetchAggregate(accessToken, wanted, c[0], c[1]) : [];
			if (!hourly) total.failed++;
			if (!daily) total.failed++;
			const hours = parseHourlySteps(hourly ?? []);
			upsertFitnessHourly(userId, hours);
			total.hours += hours.size;
			for (const [date, patch] of parseAggregateBuckets(daily ?? [])) {
				upsertFitnessDaily(userId, date, patch);
				total.days++;
			}
		}
	};
	await Promise.all(Array.from({ length: 4 }, work));
	const startMs = warsawMidnightMs(HISTORY_FROM);
	const sleep = new Map<string, number>();
	for (const s of await fetchSessions(accessToken, new Date(startMs).toISOString(), new Date(endMs).toISOString())) {
		const saved = saveSession(userId, s);
		if (!saved) continue;
		total.sessions++;
		if (saved.kind === 'sleep') sleep.set(saved.date, Math.min(1440, (sleep.get(saved.date) ?? 0) + saved.duration_min));
	}
	for (const [date, sleep_minutes] of sleep) upsertFitnessDaily(userId, date, { sleep_minutes });
	// surowe pomiary półroczami od najnowszych; każdy kawałek osobno, więc błąd jednego nie psuje reszty
	const parts: { type: string; stream: string; from: number; to: number }[] = [];
	for (let to = endMs; to > startMs; to -= RAW_CHUNK_MS) {
		for (const [type, streams] of streamsByType) {
			if (type === 'com.google.location.sample') continue;
			for (const stream of pickRawStreams(type, streams)) parts.push({ type, stream, from: Math.max(startMs, to - RAW_CHUNK_MS), to });
		}
	}
	let next = 0;
	let done = 0;
	const fetchParts = async () => {
		while (next < parts.length) {
			const p = parts[next++];
			try {
				// token żyje godzinę, a całość może trwać dłużej
				const fresh = db().prepare('SELECT * FROM google_fit_tokens WHERE user_id = ?').get(userId) as FitTokenRow | undefined;
				if (!fresh) throw new Error('Google Fit nie jest połączone.');
				// nie `+= await`: równoległe wątki nadpisywałyby sobie sumę
				const saved = await saveRawStream(userId, await freshAccessToken(fresh), p.stream, p.type, p.from, p.to);
				total.points += saved;
			} catch (err) {
				total.failed++;
				log('warn', 'google_fit_raw_failed', { source: 'google_fit', user_id: userId, data_type: p.type, from: new Date(p.from).toISOString(), error: err instanceof Error ? err.message : String(err) });
			}
			onProgress(++done / parts.length);
		}
	};
	await Promise.all(Array.from({ length: 4 }, fetchParts));
	// wstawianie nie po kolei zostawia w pliku sporo pustego miejsca
	db().exec('VACUUM');
	log('info', 'google_fit_history', { source: 'google_fit', user_id: userId, ...total });
	return total;
}

/** Pobiera wszystkie dostępne dane (waga, aktywność, tętno, sen, tkanka tłuszczowa, treningi) z ostatnich `days` dni. */
export async function syncGoogleFitWeights(userId: number, days = 90): Promise<SyncSummary> {
	const row = db().prepare('SELECT * FROM google_fit_tokens WHERE user_id = ?').get(userId) as FitTokenRow | undefined;
	if (!row) throw new Error('Google Fit nie jest połączone.');
	const clamped = Math.min(3650, Math.max(1, Math.round(days)));
	const today = localDate();
	const endMs = Date.now();
	const fromDate = new Date(Date.parse(`${today}T12:00:00Z`) - (clamped - 1) * DAY_MS).toISOString().slice(0, 10);
	const startMs = warsawMidnightMs(fromDate);
	const granted = (row.scopes ?? GOOGLE_FIT_SCOPE).split(/\s+/).filter(Boolean);
	const hasScope = (short: string) => granted.some((s) => s.endsWith(`/${short}`));

	try {
		const accessToken = await freshAccessToken(row);
		const { types: available, streamsByType } = await discoverDataSources(accessToken);

		// 1. Waga (weights)
		let weights = 0;
		if (hasScope('fitness.body.read')) {
			const pts = await fetchWeightPoints(accessToken, startMs, endMs);
			const dailyWeights = extractDailyWeights(pts);
			for (const [date, kg] of dailyWeights) upsertFitWeight(userId, date, kg);
			weights = dailyWeights.size;
		}

		// 2. Dzienne metryki (fitness_daily) w paczkach po 89 dni
		const wantedTypes = AGGREGATABLE_BY_SCOPE.filter((m) => hasScope(m.scope) && available.has(m.dataType)).map((m) => m.dataType);
		const dailyMap = new Map<string, Partial<Omit<FitnessDaily, 'date'>>>();
		const mergeDaily = (chunk: Map<string, Partial<Omit<FitnessDaily, 'date'>>>) => {
			for (const [d, p] of chunk) dailyMap.set(d, { ...(dailyMap.get(d) ?? {}), ...p });
		};

		if (wantedTypes.length) {
			for (const [cs, ce] of dayChunks(fromDate, endMs)) {
				// Google Fit przyjmuje maks. 10 typów na jedno wywołanie aggregate
				for (let i = 0; i < wantedTypes.length; i += 10) {
					const batch = wantedTypes.slice(i, i + 10);
					const buckets = await fetchAggregate(accessToken, batch, cs, ce);
					if (buckets) {
						mergeDaily(parseAggregateBuckets(buckets));
					} else {
						// fallback pojedynczo, gdyby któryś opcjonalny typ nie miał domyślnego źródła
						for (const dt of batch) {
							const single = await fetchAggregate(accessToken, [dt], cs, ce);
							if (single) mergeDaily(parseAggregateBuckets(single));
						}
					}
				}
			}
		}

		// 2b. Kroki godzina po godzinie
		if (hasScope('fitness.activity.read') && available.has('com.google.step_count.delta')) {
			for (const [cs, ce] of dayChunks(fromDate, endMs)) {
				const hourly = await fetchAggregate(accessToken, ['com.google.step_count.delta'], cs, ce, HOUR_MS);
				if (hourly) upsertFitnessHourly(userId, parseHourlySteps(hourly));
			}
		}

		// 3. Surowe punkty pomiarowe dla WSZYSTKICH odkrytych typów danych na koncie (pełna rozdzielczość)
		let rawPoints = 0;
		for (const [dt, streams] of streamsByType) {
			// pomijamy typy GPS o ekstremalnej objętości (ślad trasy co sekundę)
			if (dt === 'com.google.location.sample') continue;
			for (const streamId of pickRawStreams(dt, streams)) {
				try {
					rawPoints += await saveRawStream(userId, accessToken, streamId, dt, startMs, endMs);
				} catch (err) {
					log('warn', 'google_fit_raw_failed', { source: 'google_fit', user_id: userId, data_type: dt, error: err instanceof Error ? err.message : String(err) });
				}
			}
		}

		// 4. Sesje treningowe i sen (/sessions)
		let sessions = 0;
		const sleepFromSessions = new Map<string, number>();
		if (hasScope('fitness.activity.read') || hasScope('fitness.sleep.read')) {
			const rawSessions = await fetchSessions(accessToken, new Date(startMs).toISOString(), new Date(endMs).toISOString());
			for (const s of rawSessions) {
				const saved = saveSession(userId, s);
				if (!saved) continue;
				sessions++;
				if (saved.kind === 'sleep') {
					sleepFromSessions.set(saved.date, Math.min(1440, (sleepFromSessions.get(saved.date) ?? 0) + saved.duration_min));
				}
			}
		}
		for (const [date, mins] of sleepFromSessions) {
			const existing = dailyMap.get(date) ?? {};
			if (existing.sleep_minutes == null) dailyMap.set(date, { ...existing, sleep_minutes: mins });
		}

		for (const [date, patch] of dailyMap) upsertFitnessDaily(userId, date, patch);

		const now = new Date().toISOString();
		db().prepare('UPDATE google_fit_tokens SET last_sync_at = ?, last_error = NULL WHERE user_id = ?').run(now, userId);
		const summary: SyncSummary = {
			synced: weights + dailyMap.size + sessions,
			weights,
			days: dailyMap.size,
			sessions,
			points: rawPoints,
			types: [...available].sort()
		};
		log('info', 'google_fit_synced', { source: 'google_fit', user_id: userId, window_days: clamped, ...summary });
		return summary;
	} catch (err) {
		const msg = err instanceof Error ? err.message : String(err);
		db().prepare('UPDATE google_fit_tokens SET last_error = ? WHERE user_id = ?').run(msg, userId);
		log('warn', 'google_fit_sync_failed', { source: 'google_fit', user_id: userId, error: msg });
		throw err;
	}
}

/** Odłącza Google Fit i unieważnia token w Google (zapisane dane zostają). */
export async function disconnectGoogleFit(userId: number): Promise<void> {
	const row = db().prepare('SELECT refresh_token FROM google_fit_tokens WHERE user_id = ?').get(userId) as { refresh_token: string } | undefined;
	db().prepare('DELETE FROM google_fit_tokens WHERE user_id = ?').run(userId);
	if (row?.refresh_token) {
		fetch('https://oauth2.googleapis.com/revoke', {
			method: 'POST',
			headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
			body: new URLSearchParams({ token: row.refresh_token }),
			signal: AbortSignal.timeout(5_000)
		}).catch(() => {});
	}
	log('info', 'google_fit_disconnected', { source: 'google_fit', user_id: userId });
}

const jobs = new Map<number, FitJob>();

/** Lekki stan do odpytywania: bez liczenia pomiarów. */
export const googleFitJob = (userId: number) => ({
	connected: !!db().prepare('SELECT 1 FROM google_fit_tokens WHERE user_id = ?').get(userId),
	job: jobs.get(userId) ?? null
});

/**
 * Pobieranie w tle: rok danych trwa kilka minut, a proxy (Cloudflare) zrywa żądania po ok. 100 s.
 * Jedno naraz na użytkownika; gdy jakieś trwa, zwraca null.
 */
export function startGoogleFitJob(userId: number, kind: 'sync' | 'history', days = 90): FitJob | null {
	if (jobs.get(userId)?.state === 'running') return null;
	const job: FitJob = { id: token(), kind, state: 'running', progress: 0, summary: null, history: null, error: null };
	jobs.set(userId, job);
	void (async () => {
		try {
			if (kind === 'history') job.history = await syncGoogleFitHistory(userId, (share) => (job.progress = share));
			else job.summary = await syncGoogleFitWeights(userId, days);
			job.state = 'done';
		} catch (err) {
			job.error = err instanceof Error ? err.message : 'Błąd synchronizacji Google Fit.';
			job.state = 'failed';
			if (kind === 'history') log('warn', 'google_fit_history_failed', { source: 'google_fit', user_id: userId, error: job.error });
		}
	})();
	return job;
}

let timer: ReturnType<typeof setInterval> | null = null;
let running = false;

async function syncAllDue(): Promise<void> {
	if (running) return;
	running = true;
	try {
		const cutoff = new Date(Date.now() - 55 * 60 * 1000).toISOString();
		const rows = db()
			.prepare(
				`SELECT user_id FROM google_fit_tokens
         WHERE (last_sync_at IS NULL OR last_sync_at < ?)
           AND (last_error IS NULL OR last_error NOT LIKE '%wygasło%')`
			)
			.all(cutoff) as { user_id: number }[];
		for (const r of rows) {
			if (jobs.get(r.user_id)?.state === 'running') continue;
			try {
				await syncGoogleFitWeights(r.user_id, 14);
			} catch {
				// błąd już zapisany w last_error i logach
			}
		}
	} finally {
		running = false;
	}
}

/** Okresowa synchronizacja danych Google Fit w tle (raz na godzinę dla podłączonych kont). */
export function startGoogleFitSync(): void {
	if (timer || process.env.VITEST) return;
	timer = setInterval(() => void syncAllDue(), SYNC_INTERVAL_MS);
	timer.unref();
}
