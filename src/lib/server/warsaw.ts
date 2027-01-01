/** Początek dnia YYYY-MM-DD w Europe/Warsaw (ms UTC) — żeby dobowe kubełki zgadzały się z polskim kalendarzem. */
export function warsawMidnightMs(date: string): number {
	const [y, m, d] = date.split('-').map(Number);
	const utc = Date.UTC(y, m - 1, d, 0, 0, 0);
	const parts = new Intl.DateTimeFormat('en-CA', {
		timeZone: 'Europe/Warsaw',
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23'
	}).formatToParts(new Date(utc));
	const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
	const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'));
	return utc - (asUtc - utc);
}
