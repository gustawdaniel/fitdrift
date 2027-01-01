<script lang="ts">
	/** Góry kroków: jeden grzbiet = średnia doba w danym miesiącu albo roku. */
	import './chart.css';
	import type { Ridge } from '../../../server/activityStory';
	import { num } from '../format';

	let { ridges }: { ridges: Ridge[] } = $props();
	const LEFT = 58;
	const GAP = 34;
	const PEAK = 78;
	let width = $state(600);
	const H = $derived(PEAK + ridges.length * GAP + 12);
	const top = $derived(Math.max(1, ...ridges.flatMap((r) => r.hours)));
	const x = $derived((h: number) => LEFT + (h / 24) * (width - LEFT - 6));
	const base = (i: number) => PEAK + i * GAP;
	const name = (key: string) => (key.length === 4 ? key : new Date(`${key}-15T12:00:00Z`).toLocaleDateString('pl-PL', { month: 'short', year: '2-digit', timeZone: 'UTC' }));
	/** Gładki grzbiet przez środki godzin. */
	const path = $derived((hours: number[], b: number) => {
		const pts = [[x(0), b], ...hours.map((v, h) => [x(h + 0.5), b - (v / top) * PEAK]), [x(24), b]];
		let d = `M${pts[0]}`;
		for (let i = 1; i < pts.length; i++) {
			const mid = (pts[i - 1][0] + pts[i][0]) / 2;
			d += `C${mid},${pts[i - 1][1]} ${mid},${pts[i][1]} ${pts[i]}`;
		}
		return d;
	});
	let at = $state<{ i: number; h: number } | null>(null);
	const one = $derived(at ? ridges[at.i] : null);
	function point(e: PointerEvent) {
		const box = (e.currentTarget as Element).getBoundingClientRect();
		const i = Math.ceil((e.clientY - box.top - PEAK) / GAP);
		const h = Math.floor(((e.clientX - box.left - LEFT) / (width - LEFT - 6)) * 24);
		at = { i: Math.min(ridges.length - 1, Math.max(0, i)), h: Math.min(23, Math.max(0, h)) };
	}
</script>

<div class="fit">
	<p class="what">{#if one && at}<b>{name(one.key)}, {at.h}:00–{at.h + 1}:00</b>: średnio {num(one.hours[at.h])} kroków<br />cały dzień: {num(one.hours.reduce((a, b) => a + b, 0))}, z {one.days} dni{:else}Każdy grzbiet to przeciętna doba. Im wyższa góra, tym więcej kroków o tej godzinie.{/if}</p>
	<div bind:clientWidth={width}>
		<svg height={H} role="img" aria-label="Rozkład kroków w ciągu doby w kolejnych okresach" onpointermove={point} onpointerdown={point} onpointerleave={() => (at = null)}>
			{#each ridges as r, i (r.key)}
				<path d={path(r.hours, base(i))} fill="color-mix(in oklab, var(--carbs) {at?.i === i ? 85 : 42}%, var(--surface))" stroke="var(--carbs)" stroke-width={at?.i === i ? 2.5 : 1.5} />
				<text class:strong={at?.i === i} x="0" y={base(i) - 3}>{name(r.key)}</text>
			{/each}
			{#if at && one}<circle cx={x(at.h + 0.5)} cy={base(at.i) - (one.hours[at.h] / top) * PEAK} r="4.5" fill="var(--text-1)" stroke="var(--surface)" stroke-width="2" />{/if}
			{#each [0, 6, 12, 18, 24] as h (h)}<text x={x(h)} y={H - 32} text-anchor={h === 24 ? 'end' : 'middle'}>{h}:00</text>{/each}
		</svg>
	</div>
</div>
