import { activityStory } from '../../../lib/server/activityStory';
import { localDate } from '../../../lib/server/db';
import { googleFitStatus } from '../../../lib/server/googleFit';

const RANGES = [30, 90, 365, 0] as const;

export function load({ url, locals }) {
	const uid = locals.user!.id;
	const today = localDate();
	const raw = url.searchParams.get('n');
	const n = raw == null ? 90 : Number(raw);
	const days = (RANGES as readonly number[]).includes(n) ? n : 90;
	const { connected, job } = googleFitStatus(uid);
	return { today, days, ranges: RANGES, connected, job, story: activityStory(uid, today, days) };
}
