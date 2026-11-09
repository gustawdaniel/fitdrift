<script lang="ts">
	interface Point {
		date: string;
		value: number;
		entries: number;
	}

	let {
		series,
		target,
		kind,
		unit,
		label: name,
		selected,
		today,
		onSelect
	}: {
		series: Point[];
		target: number | null;
		/** 'max' — wartość ma być co najwyżej target, 'min' — co najmniej */
		kind: 'max' | 'min';
		unit: string;
		label: string;
		selected: string;
		today: string;
		onSelect: (date: string) => void;
	} = $props();

	let width = $state(600);
	const height = 200;
	const m = { top: 12, right: 8, bottom: 22, left: 40 };

	const innerW = $derived(Math.max(100, width - m.left - m.right));
	const innerH = height - m.top - m.bottom;
	const yMax = $derived.by(() => {
		const max = Math.max(...series.map((p) => p.value), target ?? 0, 1);
		return Math.ceil((max * 1.08) / tickStep(max)) * tickStep(max);
	});
	function tickStep(max: number): number {
		for (const s of [10, 25, 50, 100, 250, 500, 1000]) if (max / s <= 5) return s;
		return 2000;
	}
	const ticks = $derived.by(() => {
		const step = tickStep(yMax);
		const t: number[] = [];
		for (let v = 0; v <= yMax; v += step) t.push(v);
		return t;
	});
	const slot = $derived(innerW / series.length);
	// podpisy osi X: co dzień dla tygodnia, co tydzień dla miesiąca, co 2 tygodnie dla kwartału
	const labelEvery = $derived(series.length <= 10 ? 1 : series.length <= 40 ? 7 : 14);
	const barW = $derived(Math.max(2, slot - 2));
	const y = (v: number) => m.top + innerH - (v / yMax) * innerH;

	const met = (v: number) => target != null && (kind === 'max' ? v <= target : v >= target);
	// status słupka: dziś niedobór (min) to jeszcze nie porażka
	const status = (p: Point) =>
		target == null ? 'neutral' : met(p.value) ? 'good' : kind === 'min' && p.date === today ? 'neutral' : 'bad';

	let hover = $state<number | null>(null);

	function barPath(x: number, w: number, top: number, bottom: number): string {
		const h = bottom - top;
		if (h <= 0) return '';
		const r = Math.min(4, w / 2, h);
		return `M${x},${bottom} L${x},${top + r} Q${x},${top} ${x + r},${top} L${x + w - r},${top} Q${x + w},${top} ${x + w},${top + r} L${x + w},${bottom} Z`;
	}

	const label = (date: string) => `${date.slice(8, 10)}.${date.slice(5, 7)}`;
	const fmt = (n: number) => Math.round(n).toLocaleString('pl-PL');
</script>

<div class="chart" bind:clientWidth={width}>
	<svg {width} {height} role="img" aria-label={`${name} dziennie, ostatnie ${series.length} dni${target != null ? `, cel ${kind === "max" ? "maks." : "min."} ${target} ${unit}` : ""}`}>
		{#each ticks as t (t)}
			<line class="grid" x1={m.left} x2={m.left + innerW} y1={y(t)} y2={y(t)} />
			<text class="axis" x={m.left - 6} y={y(t)} dy="0.32em" text-anchor="end">{fmt(t)}</text>
		{/each}

		{#each series as p, i (p.date)}
			{@const x = m.left + i * slot + (slot - barW) / 2}
			{#if p.date === selected}
				<rect class="sel" x={m.left + i * slot} y={m.top} width={slot} height={innerH} rx="3" />
			{/if}
			{#if p.entries > 0}
				{#if kind === 'max' && target != null && p.value > target}
					<!-- do limitu zielony, nadwyżka czerwona z 2px przerwą na kresce -->
					<rect class="bar good" class:dim={hover != null && hover !== i} x={x} y={y(target)} width={barW} height={y(0) - y(target)} />
					<path class="bar bad" class:dim={hover != null && hover !== i} d={barPath(x, barW, y(p.value), y(target) - 2)} />
				{:else}
					<path class="bar {status(p)}" class:dim={hover != null && hover !== i} d={barPath(x, barW, y(p.value), y(0))} />
				{/if}
			{/if}
			{#if i % labelEvery === (series.length - 1) % labelEvery}
				<text class="axis" x={m.left + i * slot + slot / 2} y={height - 6} text-anchor="middle">{label(p.date)}</text>
			{/if}
		{/each}

		{#if target != null}
			<line class="target" x1={m.left} x2={m.left + innerW} y1={y(target)} y2={y(target)} />
		{/if}
		<line class="base" x1={m.left} x2={m.left + innerW} y1={y(0)} y2={y(0)} />

		{#each series as p, i (p.date)}
			<!-- strefa trafienia na całą wysokość kolumny -->
			<rect
				class="hit"
				x={m.left + i * slot}
				y={m.top}
				width={slot}
				height={innerH}
				role="button"
				tabindex="-1"
				aria-label={`${p.date}: ${fmt(p.value)} ${unit}`}
				onmouseenter={() => (hover = i)}
				onmouseleave={() => (hover = null)}
				onclick={() => onSelect(p.date)}
				onkeydown={(e) => e.key === 'Enter' && onSelect(p.date)}
			/>
		{/each}
	</svg>

	{#if hover != null}
		{@const p = series[hover]}
		{@const left = Math.min(Math.max(m.left + hover * slot + slot / 2, 70), width - 70)}
		<div class="tip" style:left="{left}px">
			<strong>{label(p.date)}</strong>
			{#if p.entries === 0}
				<span class="muted">brak wpisów</span>
			{:else}
				<span>{fmt(p.value)} {unit} · {p.entries} wpis.</span>
				{#if target != null}
					<span class={status(p)}>
						{met(p.value) ? '✓' : status(p) === 'neutral' ? '…' : '✗'}
						{kind === 'max'
							? met(p.value) ? `w limicie, zapas ${fmt(target - p.value)}` : `ponad limit o ${fmt(p.value - target)}`
							: met(p.value) ? `cel osiągnięty (+${fmt(p.value - target)})` : `brakowało ${fmt(target - p.value)}`}
					</span>
				{/if}
			{/if}
		</div>
	{/if}
	{#if target != null}
		<p class="legend"><span class="sw-line"></span>{kind === 'max' ? 'limit' : 'minimum'} {fmt(target)} {unit}</p>
	{/if}
</div>

<style>
	.chart { position: relative; width: 100%; }
	svg { display: block; overflow: visible; }
	.grid { stroke: var(--grid); stroke-width: 1; }
	.base { stroke: var(--border-strong); stroke-width: 1; }
	.axis { fill: var(--text-3); font-size: 11px; font-variant-numeric: tabular-nums; }
	.bar { fill: var(--neutral); transition: opacity 0.1s; }
	.bar.good { fill: var(--good); }
	.bar.bad { fill: var(--bad); }
	.bar.dim { opacity: 0.55; }
	.sel { fill: color-mix(in srgb, var(--neutral) 14%, transparent); }
	.target { stroke: var(--text-2); stroke-width: 1.5; stroke-dasharray: 4 3; }
	.hit { fill: transparent; cursor: pointer; outline: none; }
	.tip {
		position: absolute; top: 0; transform: translateX(-50%);
		background: var(--bg); border: 1px solid var(--border-strong); border-radius: 8px;
		padding: 0.35rem 0.55rem; font-size: 0.8rem; pointer-events: none;
		display: flex; flex-direction: column; white-space: nowrap; z-index: 2;
	}
	.muted { color: var(--text-3); }
	.tip .good { color: var(--good); }
	.tip .bad { color: var(--bad); }
	.tip .neutral { color: var(--text-2); }
	.legend { margin: 0.25rem 0 0; color: var(--text-3); font-size: 0.78rem; display: flex; align-items: center; gap: 0.4rem; }
	.sw-line { width: 16px; border-top: 2px dashed var(--text-2); display: inline-block; }
</style>
