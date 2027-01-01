import { json } from '@sveltejs/kit';
import { getSettings, isDate, LANGS, REVIEW_LEVELS, setSetting, THEMES, type Lang, type NumericSetting, type ReviewLevel, type Theme } from '../../../lib/server/db';

const RANGES: Record<NumericSetting, { min: number; max: number; nullable: boolean; label: string }> = {
	budget_kcal: { min: 800, max: 6000, nullable: false, label: 'Limit kcal' },
	protein_min_g: { min: 10, max: 400, nullable: true, label: 'Cel białka' },
	carbs_max_g: { min: 10, max: 800, nullable: true, label: 'Limit węglowodanów' },
	fat_max_g: { min: 5, max: 400, nullable: true, label: 'Limit tłuszczu' },
	goal_weight: { min: 20, max: 400, nullable: true, label: 'Waga docelowa' },
	height_cm: { min: 100, max: 250, nullable: false, label: 'Wzrost' }
};

export async function POST({ request, locals }) {
	const uid = locals.user!.id;
	let body: Record<string, unknown>;
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Nieprawidłowy JSON.' }, { status: 400 });
	}

	for (const [key, r] of Object.entries(RANGES) as [NumericSetting, (typeof RANGES)[NumericSetting]][]) {
		if (!(key in body)) continue;
		const v = body[key];
		if (v === null && r.nullable) {
			setSetting(uid, key, null);
			continue;
		}
		if (typeof v !== 'number' || !Number.isFinite(v) || v < r.min || v > r.max) {
			return json({ error: `${r.label}: podaj liczbę ${r.min}–${r.max}.` }, { status: 400 });
		}
		setSetting(uid, key, Math.round(v * 10) / 10);
	}
	if ('sex' in body) {
		if (body.sex !== 'male' && body.sex !== 'female') {
			return json({ error: 'Płeć: male lub female.' }, { status: 400 });
		}
		setSetting(uid, 'sex', body.sex);
	}
	if ('theme' in body) {
		if (!THEMES.includes(body.theme as Theme)) return json({ error: `Motyw: ${THEMES.join(', ')}.` }, { status: 400 });
		setSetting(uid, 'theme', body.theme as Theme);
	}
	if ('lang' in body) {
		if (!LANGS.includes(body.lang as Lang)) return json({ error: `Język: ${LANGS.join(', ')}.` }, { status: 400 });
		setSetting(uid, 'lang', body.lang as Lang);
	}
	if ('review' in body) {
		if (!REVIEW_LEVELS.includes(body.review as ReviewLevel)) return json({ error: `Sprawdzanie: ${REVIEW_LEVELS.join(', ')}.` }, { status: 400 });
		setSetting(uid, 'review', body.review as ReviewLevel);
	}
	if ('birth_date' in body) {
		if (!isDate(body.birth_date)) return json({ error: 'Data urodzenia: RRRR-MM-DD.' }, { status: 400 });
		setSetting(uid, 'birth_date', body.birth_date);
	}
	return json(getSettings(uid));
}
