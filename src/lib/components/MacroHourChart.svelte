<script lang="ts">
	/** Histogram pory dnia: słupek na godzinę, segmenty białko / węgle / tłuszcz (g średnio na dzień). */
	interface HourPoint {
		hour: number;
		protein: number;
		carbs: number;
		fat: number;
		kcal: number;
		entries: number;
	}

	let { hours }: { hours: HourPoint[] } = $props();

	const MACROS = [
		{ key: 'protein', label: 'Białko' },
		{ key: 'carbs', label: 'Węgle' },
		{ key: 'fat', label: 'Tłuszcz' }
	] as const;

	let width = $state(600);
	const height = 200;
	const m = { top: 12, right: 8, bottom: 22, left: 40 };
	const GAP = 2; // px przerwy między segmentami stosu

	const innerW = $derived(Math.max(100, width - m.left - m.right));
	const innerH = height - m.top - m.bottom;
	const total = (p: HourPoint) => p.protein + p.carbs + p.fat;

	function tickStep(max: number): number {
		for (const s of [5, 10, 20, 25, 50, 100, 200]) if (max / s <= 5) return s;
		return 500;
	}
	const yMax = $derived.by(() => {
		const max = Math.max(...hours.map(total), 1);
		const step = tickStep(max);
		return Math.ceil((max * 1.08) / step) * step;
	});
	const ticks = $derived.by(() => {
		const step = tickStep(yMax);
		const t: number[] = [];
		for (let v = 0; v <= yMax; v += step) t.push(v);
		return t;
	});
	const slot = $derived(innerW / 24);
	const barW = $derived(Math.max(3, slot - 3));
	const y = (v: number) => m.top + innerH - (v / yMax) * innerH;

	/** Segmenty od dołu; przerwa 2 px nad każdym poza najwyższym, zaokrąglony tylko wierzch stosu. */
	function stack(p: HourPoint) {
		const out: { key: string; top: number; bottom: number; last: boolean }[] = [];
		let acc = 0;
		const present = MACROS.filter((mc) => p[mc.key] > 0);
		present.forEach((mc, i) => {
			const bottom = y(acc);
			acc += p[mc.key];
			const last = i === present.length - 1;
			out.push({ key: mc.key, top: y(acc) + (last ? 0 : GAP / 2), bottom: bottom - (i === 0 ? 0 : GAP / 2), last });
		});
		return out;
	}

	function segPath(x: number, w: number, top: number, bottom: number, round: boolean): string {
		const h = bottom - top;
		if (h <= 0.5) return '';
		const r = round ? Math.min(4, w / 2, h) : 0;
		return `M${x},${bottom} L${x},${top + r} Q${x},${top} ${x + r},${top} L${x + w - r},${top} Q${x + w},${top} ${x + w},${top + r} L${x + w},${bottom} Z`;
	}

	let hover = $state<number | null>(null);
	const fmt = (n: number, d = 0) => n.toLocaleString('pl-PL', { maximumFractionDigits: d });
	const hh = (h: number) => `${String(h).padStart(2, '0')}:00`;
</script>

<div class="chart" bind:clientWidth={width}>
	<svg {width} {height} role="img" aria-label="Makroskładniki według godziny posiłku, gramy średnio na dzień">
		{#each ticks as t (t)}
			<line class="grid" x1={m.left} x2={m.left + innerW} y1={y(t)} y2={y(t)} />
			<text class="axis" x={m.left - 6} y={y(t)} dy="0.32em" text-anchor="end">{fmt(t)}</text>
		{/each}

		{#each hours as p, i (p.hour)}
			{@const x = m.left + i * slot + (slot - barW) / 2}
			{#each stack(p) as s (s.key)}
				<path class="seg {s.key}" class:dim={hover != null && hover !== i} d={segPath(x, barW, s.top, s.bottom, s.last)} />
			{/each}
			{#if p.hour % 3 === 0}
				<text class="axis" x={m.left + i * slot + slot / 2} y={height - 6} text-anchor="middle">{p.hour}</text>
			{/if}
		{/each}
		<line class="base" x1={m.left} x2={m.left + innerW} y1={y(0)} y2={y(0)} />

		{#each hours as p, i (p.hour)}
			<rect
				class="hit"
				x={m.left + i * slot}
				y={m.top}
				width={slot}
				height={innerH}
				role="button"
				tabindex="-1"
				aria-label={`${hh(p.hour)}: białko ${fmt(p.protein)} g, węgle ${fmt(p.carbs)} g, tłuszcz ${fmt(p.fat)} g`}
				onmouseenter={() => (hover = i)}
				onmouseleave={() => (hover = null)}
				onclick={() => (hover = hover === i ? null : i)}
				onkeydown={(e) => e.key === 'Enter' && (hover = hover === i ? null : i)}
			/>
		{/each}
	</svg>

	{#if hover != null}
		{@const p = hours[hover]}
		{@const left = Math.min(Math.max(m.left + hover * slot + slot / 2, 80), width - 80)}
		<div class="tip" style:left="{left}px">
			<strong>{hh(p.hour)}–{String(p.hour).padStart(2, '0')}:59</strong>
			{#if p.entries === 0}
				<span class="muted">brak posiłków</span>
			{:else}
				{#each MACROS as mc (mc.key)}
					<span class="row"><i class="sw {mc.key}"></i>{mc.label}<b>{fmt(p[mc.key], 1)} g</b></span>
				{/each}
				<span class="muted">{fmt(p.kcal)} kcal · {p.entries} wpis.</span>
			{/if}
		</div>
	{/if}

	<p class="legend">
		{#each MACROS as mc (mc.key)}
			<span><i class="sw {mc.key}"></i>{mc.label}</span>
		{/each}
		<span class="unit">g / dzień · godzina posiłku</span>
	</p>
</div>

<style>
	.chart { position: relative; width: 100%; }
	svg { display: block; overflow: visible; }
	.grid { stroke: var(--grid); stroke-width: 1; }
	.base { stroke: var(--border-strong); stroke-width: 1; }
	.axis { fill: var(--text-3); font-size: 11px; font-variant-numeric: tabular-nums; }
	.seg { transition: opacity 0.1s; }
	.seg.protein { fill: var(--protein); }
	.seg.carbs { fill: var(--carbs); }
	.seg.fat { fill: var(--fat); }
	.seg.dim { opacity: 0.45; }
	.hit { fill: transparent; cursor: pointer; outline: none; }
	.tip {
		position: absolute; top: 0; transform: translateX(-50%);
		background: var(--bg); border: 1px solid var(--border-strong); border-radius: 8px;
		padding: 0.4rem 0.6rem; font-size: 0.8rem; pointer-events: none;
		display: flex; flex-direction: column; gap: 0.1rem; white-space: nowrap; z-index: 2;
	}
	.row { display: flex; align-items: center; gap: 0.4rem; color: var(--text-2); }
	.row b { margin-left: auto; padding-left: 0.75rem; color: var(--text-1); font-weight: 600; font-variant-numeric: tabular-nums; }
	.muted { color: var(--text-3); }
	.sw { width: 10px; height: 10px; border-radius: 3px; display: inline-block; flex: none; }
	.sw.protein { background: var(--protein); }
	.sw.carbs { background: var(--carbs); }
	.sw.fat { background: var(--fat); }
	.legend { margin: 0.4rem 0 0; display: flex; flex-wrap: wrap; align-items: center; gap: 0.35rem 0.9rem; font-size: 0.78rem; color: var(--text-2); }
	.legend span { display: inline-flex; align-items: center; gap: 0.35rem; }
	.legend .unit { color: var(--text-3); margin-left: auto; }
</style>
