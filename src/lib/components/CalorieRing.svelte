<script lang="ts">
	import Flame from './KcalIcon.svelte';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import CircleX from '@lucide/svelte/icons/circle-x';
	/**
	 * Pierścień kalorii: łuk 270° złożony z segmentów makro (kcal z białka / węgli / tłuszczu).
	 * Skala = max(limit, zjedzone) — po przekroczeniu kreska limitu cofa się, a nadwyżkę
	 * obrysowuje czerwony łuk zewnętrzny.
	 */
	let {
		kcal,
		limit,
		protein,
		carbs,
		fat
	}: { kcal: number; limit: number; protein: number; carbs: number; fat: number } = $props();

	const size = 220;
	const stroke = 16;
	const r = (size - stroke) / 2 - 6;
	const cx = size / 2;
	const cy = size / 2;
	const SWEEP = 270;
	const START = 135; // stopnie, 0 = godzina 3, zgodnie z ruchem wskazówek

	const scale = $derived(Math.max(limit, kcal, 1));
	const over = $derived(kcal > limit);

	// kcal z makro; normalizujemy do sumy kcal (etykiety bywają niespójne z 4/4/9)
	const segments = $derived.by(() => {
		const raw = [
			{ key: 'protein', v: protein * 4 },
			{ key: 'carbs', v: carbs * 4 },
			{ key: 'fat', v: fat * 9 }
		];
		const sum = raw.reduce((s, x) => s + x.v, 0);
		if (kcal <= 0) return [];
		const k = sum > 0 ? kcal / sum : 0;
		let acc = 0;
		const out: { key: string; from: number; to: number }[] = [];
		const parts = sum > 0 ? raw : [{ key: 'other', v: kcal }];
		for (const x of parts) {
			const v = sum > 0 ? x.v * k : x.v;
			if (v <= 0) continue;
			out.push({ key: x.key, from: acc, to: acc + v });
			acc += v;
		}
		return out;
	});

	const deg = (v: number) => START + (v / scale) * SWEEP;
	function pt(angle: number, radius = r) {
		const a = (angle * Math.PI) / 180;
		return [cx + radius * Math.cos(a), cy + radius * Math.sin(a)];
	}
	function arc(a0: number, a1: number, radius = r) {
		if (a1 - a0 <= 0.01) return '';
		const [x0, y0] = pt(a0, radius);
		const [x1, y1] = pt(a1, radius);
		return `M${x0},${y0} A${radius},${radius} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1},${y1}`;
	}
	// 2px przerwy między segmentami (w stopniach na promieniu r)
	const GAP = (2 / (2 * Math.PI * r)) * 360;

	const limitAngle = $derived(deg(limit));
	const tickIn = $derived(pt(limitAngle, r - stroke / 2 - 4));
	const tickOut = $derived(pt(limitAngle, r + stroke / 2 + 4));
	const fmt = (n: number) => Math.round(n).toLocaleString('pl-PL');
	const pct = $derived(Math.round((kcal / limit) * 100));
</script>

<div class="ring">
	<svg viewBox="0 0 {size} {size}" width={size} height={size} role="img" aria-label="Kalorie: {fmt(kcal)} z {fmt(limit)} kcal">
		<path class="track" d={arc(START, START + SWEEP)} stroke-width={stroke} />
		{#each segments as s, i (s.key)}
			<path
				class="seg {s.key}"
				d={arc(deg(s.from) + (i ? GAP / 2 : 0), deg(s.to) - (i < segments.length - 1 ? GAP / 2 : 0))}
				stroke-width={stroke}
			/>
		{/each}
		{#if over}
			<path class="over" d={arc(limitAngle, deg(kcal), r + stroke / 2 + 5)} />
		{/if}
		<line class="tick" x1={tickIn[0]} y1={tickIn[1]} x2={tickOut[0]} y2={tickOut[1]} />
	</svg>
	<div class="center">
		<span class="flame"><Flame size={18} strokeWidth={2.25} /></span>
		<strong>{fmt(kcal)}</strong>
		<span class="of">/ {fmt(limit)} kcal</span>
		<span class="pill {over ? 'bad' : 'good'}" title={over ? 'Ponad limit' : 'Zostało do limitu'}>
			{#if over}<CircleX size={14} strokeWidth={2.5} />+{fmt(kcal - limit)}{:else}<CircleCheck size={14} strokeWidth={2.5} />{fmt(limit - kcal)}{/if}
		</span>
		<span class="pct">{pct}%</span>
	</div>
</div>

<style>
	.ring { position: relative; width: 220px; height: 220px; margin: 0 auto; }
	svg { display: block; overflow: visible; }
	path { fill: none; stroke-linecap: butt; }
	.track { stroke: var(--track); stroke-linecap: round; }
	.seg.protein { stroke: var(--protein); }
	.seg.carbs { stroke: var(--carbs); }
	.seg.fat { stroke: var(--fat); }
	.seg.other { stroke: var(--text-3); }
	.over { stroke: var(--bad); stroke-width: 4; stroke-linecap: round; }
	.tick { stroke: var(--text-1); stroke-width: 2.5; stroke-linecap: round; }
	.center { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0.15rem; padding-top: 0.5rem; }
	.center strong { font-size: 2.6rem; line-height: 1; letter-spacing: -0.03em; font-variant-numeric: tabular-nums; }
	.of { color: var(--text-3); font-size: 0.85rem; }
	.flame { color: var(--kcal); margin-bottom: 0.1rem; }
	.pill { display: inline-flex; align-items: center; gap: 0.3rem; font-variant-numeric: tabular-nums; margin-top: 0.45rem; font-size: 0.78rem; font-weight: 600; border-radius: 999px; padding: 0.22rem 0.6rem; }
	.pill.good { color: var(--good); background: color-mix(in srgb, var(--good) 14%, transparent); }
	.pill.bad { color: var(--bad-text); background: color-mix(in srgb, var(--bad) 18%, transparent); }
	.pct { position: absolute; bottom: 14px; color: var(--text-3); font-size: 0.75rem; font-variant-numeric: tabular-nums; }
</style>
