<script lang="ts">
	/** Każdy składnik w osobnym pasku: wysokość = część normy, kreska = 100%. */
	import { adequacy, timeTicks, type NutrientPoint } from '../../evolution';
	import { num } from './format';

	let { defs, points, at = $bindable() }: { defs: { key: string; label: string; limit: boolean }[]; points: NutrientPoint[]; at: number } = $props();
	const ROW = 38;
	const TALL = 30;
	const LEFT = 70;
	const RIGHT = 46;
	let width = $state(600);
	const t0 = $derived(Date.parse(points[0].date));
	const span = $derived(Math.max(1, Date.parse(points[points.length - 1].date) - t0));
	const x = $derived((date: string) => LEFT + ((Date.parse(date) - t0) / span) * (width - LEFT - RIGHT));
	const bar = $derived(Math.max(1.5, Math.min(16, ((width - LEFT - RIGHT) / points.length) * 0.8)));
	const H = $derived(defs.length * ROW + 18);
	const tone = (part: number, limit: boolean) => `color-mix(in srgb, var(--good) ${Math.round(Math.min(1, Math.max(0, (adequacy(part, limit) - 0.3) / 0.7)) * 100)}%, var(--fat))`;
	const ticks = $derived(timeTicks(points[0].date, points[points.length - 1].date).filter((_, i, all) => i % Math.ceil(all.length / Math.max(2, Math.floor((width - LEFT - RIGHT) / 48))) === 0));
	function point(e: PointerEvent) {
		const px = e.clientX - (e.currentTarget as Element).getBoundingClientRect().left;
		at = points.reduce((best, p, i) => (Math.abs(x(p.date) - px) < Math.abs(x(points[best].date) - px) ? i : best), 0);
	}
</script>

<div bind:clientWidth={width}>
	<svg height={H} role="img" aria-label="Witaminy i minerały w czasie względem normy" onpointermove={point} onpointerdown={point}>
		{#each ticks as t (t.date)}<line x1={x(t.date)} x2={x(t.date)} y1="0" y2={H - 16} /><text x={x(t.date)} y={H - 3} text-anchor="middle">{t.label}</text>{/each}
		{#each defs as n, k (n.key)}
			{@const base = k * ROW + TALL + 3}
			{@const now = points[at].part[k]}
			<text class="name" x="0" y={base - TALL / 2} dy=".34em">{n.label}</text>
			{#each points as p, i (p.date)}{#if p.part[k] != null}{@const h = Math.max(1, (Math.min(1.5, p.part[k]) / 1.5) * TALL)}<rect x={x(p.date) - bar / 2} y={base - h} width={bar} height={h} rx="1" style:fill={tone(p.part[k], n.limit)} opacity={i === at ? 1 : 0.72} />{/if}{/each}
			<line x1={LEFT} x2={width - RIGHT} y1={base} y2={base} />
			<line class="norm" x1={LEFT} x2={width - RIGHT} y1={base - TALL / 1.5} y2={base - TALL / 1.5} />
			<text class="name" x={width} y={base - TALL / 2} dy=".34em" text-anchor="end">{now == null ? '–' : `${num(now * 100)}%`}</text>
		{/each}
		<line class="cursor" x1={x(points[at].date)} x2={x(points[at].date)} y1="0" y2={H - 16} />
	</svg>
</div>

<style>
	svg { display: block; width: 100%; cursor: crosshair; touch-action: pan-y; }
	line { stroke: var(--grid); }
	.norm { stroke: var(--text-2); stroke-width: 1; opacity: 0.7; }
	.cursor { stroke: var(--text-1); opacity: 0.6; }
	text { fill: var(--text-3); font-size: 10px; }
	.name { fill: var(--text-2); font-size: 11px; }
</style>
