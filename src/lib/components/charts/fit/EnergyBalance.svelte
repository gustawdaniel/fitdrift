<script lang="ts">
	/** Spalone (spoczynek + ruch) jako słupek, zjedzone jako kropka. Jedna oś kcal. */
	import './chart.css';
	import type { EnergyPoint } from '../../../server/activityStory';
	import { dayName, num } from '../format';

	let { points }: { points: EnergyPoint[] } = $props();
	const H = 240;
	const m = { top: 10, right: 4, bottom: 22, left: 44 };
	let width = $state(600);
	// przy długim zakresie łączymy po 7 kolejnych dni z danymi
	const size = $derived(points.length > 100 ? 7 : 1);
	const groups = $derived(
		Array.from({ length: Math.ceil(points.length / size) }, (_, i) => {
			const own = points.slice(i * size, (i + 1) * size);
			const avg = (k: 'eaten' | 'base' | 'move') => own.reduce((s, p) => s + p[k], 0) / own.length;
			return { from: own[0].date, to: own[own.length - 1].date, eaten: avg('eaten'), base: avg('base'), move: avg('move') };
		})
	);
	const mean = $derived(points.reduce((s, p) => s + p.eaten - p.base - p.move, 0) / points.length);
	const top = $derived(Math.ceil(Math.max(...groups.map((g) => Math.max(g.eaten, g.base + g.move))) / 1000) * 1000);
	const slot = $derived((width - m.left - m.right) / groups.length);
	const bar = $derived(Math.max(1.5, Math.min(18, slot * 0.72)));
	const y = $derived((v: number) => H - m.bottom - (v / top) * (H - m.top - m.bottom));
	const cx = $derived((i: number) => m.left + (i + 0.5) * slot);
	let at = $state<number | null>(null);
	const one = $derived(at == null ? null : (groups[at] ?? null));
	function point(e: PointerEvent) {
		const box = (e.currentTarget as Element).getBoundingClientRect();
		at = Math.min(groups.length - 1, Math.max(0, Math.floor((e.clientX - box.left - m.left) / slot)));
	}
	const signed = (v: number) => `${v > 0 ? '+' : '−'}${num(Math.abs(v))} kcal`;
</script>

<div class="fit">
	<p class="what">{#if one}<b>{dayName(one.from)}{#if one.from !== one.to}–{dayName(one.to)}{/if}: {signed(one.eaten - one.base - one.move)}</b><br />zjedzone {num(one.eaten)}, spoczynek {num(one.base)}, ruch {num(one.move)} kcal{:else}<b>Średni bilans: {signed(mean)} dziennie</b><br />z {points.length} dni, w których są i posiłki, i dane o ruchu{/if}</p>
	<div bind:clientWidth={width}>
		<svg height={H} role="img" aria-label="Kalorie zjedzone i spalone" onpointermove={point} onpointerdown={point} onpointerleave={() => (at = null)}>
			{#each Array.from({ length: top / 1000 + 1 }, (_, i) => i * 1000) as t (t)}<line class="grid" x1={m.left} x2={width - m.right} y1={y(t)} y2={y(t)} /><text x={m.left - 6} y={y(t)} dy=".32em" text-anchor="end">{num(t)}</text>{/each}
			{#each groups as g, i (g.from)}
				<g opacity={at == null || at === i ? 1 : 0.5}>
					<rect x={cx(i) - bar / 2} width={bar} y={y(g.base)} height={y(0) - y(g.base)} fill="var(--border-strong)" />
					<rect x={cx(i) - bar / 2} width={bar} y={y(g.base + g.move)} height={Math.max(0, y(g.base) - y(g.base + g.move) - 1.5)} rx="1.5" fill="var(--carbs)" />
					<circle cx={cx(i)} cy={y(g.eaten)} r={Math.max(2.5, Math.min(4.5, slot * 0.4))} fill="var(--fat)" stroke="var(--surface)" stroke-width="1.5" />
				</g>
			{/each}
			<text x={m.left} y={H - 5}>{dayName(groups[0].from)}</text><text x={width - m.right} y={H - 5} text-anchor="end">{dayName(groups[groups.length - 1].to)}</text>
		</svg>
	</div>
	<p class="legend"><span><i style:background="var(--fat)" style:border-radius="50%"></i>zjedzone</span><span><i style:background="var(--carbs)"></i>spalone ruchem</span><span><i style:background="var(--border-strong)"></i>spalone w spoczynku</span></p>
	<p class="note">Spalone kalorie to szacunek Google Fit, a zjedzone zależą od kompletności wpisów{#if size > 1}. Każdy słupek to średnia z 7 kolejnych dni z danymi{/if}.</p>
</div>
