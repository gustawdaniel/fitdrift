export const num = (n: number | null | undefined, digits = 0) => (n == null ? '–' : n.toLocaleString('pl-PL', { maximumFractionDigits: digits }));
export const dayName = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('pl-PL', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
export const clockTime = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(Math.floor(min % 60)).padStart(2, '0')}`;
export const MACROS = [
	{ key: 'protein', label: 'Białko', of: 'białka' },
	{ key: 'carbs', label: 'Węgle', of: 'węgli' },
	{ key: 'fat', label: 'Tłuszcz', of: 'tłuszczu' }
] as const;
export type MacroKey = (typeof MACROS)[number]['key'];
/** Kąt na zegarze, który zaczyna się na dole i idzie zgodnie ze wskazówkami: część koła 0–1 → punkt. */
export const dial = (part: number, r: number): [number, number] => [-Math.sin(part * 2 * Math.PI) * r, Math.cos(part * 2 * Math.PI) * r];
/** Wycinek pierścienia od `a` do `b` (części koła). */
export function sector(a: number, b: number, r0: number, r1: number): string {
	const big = b - a > 0.5 ? 1 : 0;
	const p = (x: number, r: number) => dial(x, r).map((v) => v.toFixed(2)).join(',');
	return `M${p(a, r0)}L${p(a, r1)}A${r1},${r1} 0 ${big} 1 ${p(b, r1)}L${p(b, r0)}A${r0},${r0} 0 ${big} 0 ${p(a, r0)}Z`;
}
