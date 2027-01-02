<script lang="ts">
	/** Każde ważenie osobno, z porą dnia: rano waży się mniej niż wieczorem. */
	import './chart.css';
	import type { WeighIn } from '../../../server/activityStory';
	import { clockTime, dayName, num } from '../format';

	let { points }: { points: WeighIn[] } = $props();
	const H = 250;
	const m = { top: 12, right: 8, bottom: 22, left: 40 };
	let width = $state(600);
	const part = (p: WeighIn) => (p.at >= 240 && p.at < 720 ? 'rano' : p.at >= 1080 || p.at < 240 ? 'wieczorem' : 'w dzień');
	const COLOR: Record<string, string> = { rano: 'var(--carbs)', 'w dzień': 'var(--text-3)', wieczorem: 'var(--fat)' };
	const t = (p: WeighIn) => Date.parse(`${p.date}T00:00:00Z`) + p.at * 60_000;
	const span = $derived([t(points[0]), t(points[points.length - 1])]);
	const lo = $derived(Math.floor(Math.min(...points.map((p) => p.kg)) - 0.5));
	const hi = $derived(Math.ceil(Math.max(...points.map((p) => p.kg)) + 0.5));
	const step = $derived(Math.max(1, Math.ceil((hi - lo) / 5)));
	const x = $derived((p: WeighIn) => m.left + 6 + ((t(p) - span[0]) / Math.max(1, span[1] - span[0])) * (width - m.left - m.right - 12));
	const y = $derived((v: number) => H - m.bottom - ((v - lo) / (hi - lo)) * (H - m.top - m.bottom));
	// różnica tego samego dnia między pierwszym a ostatnim ważeniem
	const gaps = $derived.by(() => {
		const by = Map.groupBy(points, (p) => p.date);
		return [...by.values()].filter((d) => d.length > 1 && part(d[0]) === 'rano' && part(d[d.length - 1]) === 'wieczorem').map((d) => d[d.length - 1].kg - d[0].kg);
	});
	let at = $state<WeighIn | null>(null);
	function point(e: PointerEvent) {
		const box = (e.currentTarget as Element).getBoundingClientRect();
		const [px, py] = [e.clientX - box.left, e.clientY - box.top];
		at = points.reduce((a, p) => (Math.hypot(x(p) - px, y(p.kg) - py) < Math.hypot(x(a) - px, y(a.kg) - py) ? p : a));
	}
</script>

<div class="fit">
	<p class="what">{#if at}<b>{num(at.kg, 1)} kg</b> {part(at)} o {clockTime(at.at)}<br />{dayName(at.date)} {at.date.slice(0, 4)}{:else}<b>{points.length} ważeń</b>, każde z godziną<br />{#if gaps.length}W dniach z dwoma pomiarami wieczór różni się od ranka średnio o {num(gaps.reduce((a, b) => a + b, 0) / gaps.length, 1)} kg (dni: {gaps.length}){/if}{/if}</p>
	<div bind:clientWidth={width}>
		<svg height={H} role="img" aria-label="Wszystkie pomiary wagi" onpointermove={point} onpointerdown={point} onpointerleave={() => (at = null)}>
			{#each Array.from({ length: Math.floor((hi - lo) / step) + 1 }, (_, i) => lo + i * step) as v (v)}<line class="grid" x1={m.left} x2={width - m.right} y1={y(v)} y2={y(v)} /><text x={m.left - 6} y={y(v)} dy=".32em" text-anchor="end">{v}</text>{/each}
			<path d={points.map((p, i) => `${i ? 'L' : 'M'}${x(p)},${y(p.kg)}`).join('')} fill="none" stroke="var(--border-strong)" stroke-width="1.2" />
			{#each points as p, i (i)}<circle cx={x(p)} cy={y(p.kg)} r={at === p ? 6 : points.length > 120 ? 3 : 4.5} style:fill={COLOR[part(p)]} stroke="var(--surface)" stroke-width="1.5" />{/each}
			<text x={m.left} y={H - 5}>{dayName(points[0].date)} {points[0].date.slice(0, 4)}</text><text x={width - m.right} y={H - 5} text-anchor="end">{dayName(points[points.length - 1].date)} {points[points.length - 1].date.slice(0, 4)}</text>
		</svg>
	</div>
	<p class="legend">{#each Object.entries(COLOR) as [k, c] (k)}<span><i style:background={c} style:border-radius="50%"></i>{k}</span>{/each}</p>
</div>
