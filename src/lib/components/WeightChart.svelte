<script lang="ts">
	interface WeightPoint {
		date: string;
		weight: number | null;
	}

	let { weights, goal = null }: { weights: WeightPoint[]; goal?: number | null } = $props();

	const RANGES = [
		{ key: '90', label: '90 dni', days: 90 },
		{ key: '365', label: 'Rok', days: 365 },
		{ key: 'all', label: 'Wszystko', days: Infinity }
	] as const;
	let range = $state<(typeof RANGES)[number]['key']>('all');

	let width = $state(600);
	const height = 200;
	const m = { top: 12, right: 12, bottom: 22, left: 40 };
	const DAY = 86_400_000;

	const t = (date: string) => Date.parse(`${date}T00:00:00Z`);

	const points = $derived.by(() => {
		const all = weights.filter((w): w is { date: string; weight: number } => w.weight != null);
		const days = RANGES.find((r) => r.key === range)!.days;
		if (!Number.isFinite(days)) return all;
		const cutoff = Date.now() - days * DAY;
		return all.filter((w) => t(w.date) >= cutoff);
	});

	const innerW = $derived(Math.max(100, width - m.left - m.right));
	const innerH = height - m.top - m.bottom;

	const xDomain = $derived.by(() => {
		if (points.length === 0) return [Date.now() - 30 * DAY, Date.now()];
		const a = t(points[0].date);
		const b = t(points.at(-1)!.date);
		return a === b ? [a - 7 * DAY, b + 7 * DAY] : [a, b];
	});
	const yDomain = $derived.by(() => {
		const vals = points.map((p) => p.weight);
		if (goal != null) vals.push(goal);
		if (vals.length === 0) return [60, 90];
		return [Math.floor(Math.min(...vals) - 1), Math.ceil(Math.max(...vals) + 1)];
	});
	const x = (ms: number) => m.left + ((ms - xDomain[0]) / (xDomain[1] - xDomain[0])) * innerW;
	const y = (v: number) => m.top + innerH - ((v - yDomain[0]) / (yDomain[1] - yDomain[0])) * innerH;

	const yTicks = $derived.by(() => {
		const span = yDomain[1] - yDomain[0];
		const step = span <= 6 ? 1 : span <= 15 ? 2 : 5;
		const out: number[] = [];
		for (let v = Math.ceil(yDomain[0] / step) * step; v <= yDomain[1]; v += step) out.push(v);
		return out;
	});
	const xTicks = $derived.by(() => {
		const n = Math.max(2, Math.min(5, Math.floor(innerW / 110)));
		return Array.from({ length: n }, (_, i) => xDomain[0] + ((xDomain[1] - xDomain[0]) * i) / (n - 1));
	});

	// przerwy > 30 dni bez pomiaru rysujemy przerywaną linią — ciągła sugerowałaby równy trend
	const GAP = 30 * DAY;
	const paths = $derived.by(() => {
		let solid = '';
		let gaps = '';
		points.forEach((p, i) => {
			const pt = `${x(t(p.date))},${y(p.weight)}`;
			if (i === 0) {
				solid += `M${pt}`;
				return;
			}
			const prev = points[i - 1];
			if (t(p.date) - t(prev.date) > GAP) {
				gaps += `M${x(t(prev.date))},${y(prev.weight)} L${pt} `;
				solid += ` M${pt}`;
			} else solid += ` L${pt}`;
		});
		return { solid, gaps };
	});

	let hover = $state<number | null>(null);

	function onMove(e: PointerEvent) {
		if (points.length === 0) return;
		const rect = (e.currentTarget as SVGElement).getBoundingClientRect();
		const px = e.clientX - rect.left;
		let best = 0;
		let bestD = Infinity;
		points.forEach((p, i) => {
			const d = Math.abs(x(t(p.date)) - px);
			if (d < bestD) {
				bestD = d;
				best = i;
			}
		});
		hover = best;
	}

	const fmtDate = (ms: number) => {
		const d = new Date(ms);
		return `${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCMonth() + 1).padStart(2, '0')}.${String(d.getUTCFullYear()).slice(2)}`;
	};
	const change = $derived(points.length >= 2 ? points.at(-1)!.weight - points[0].weight : null);
</script>

<div class="head">
	<div class="ranges" role="group" aria-label="Zakres">
		{#each RANGES as r (r.key)}
			<button class:active={range === r.key} onclick={() => (range = r.key)}>{r.label}</button>
		{/each}
	</div>
	{#if change != null}
		<span class="muted">{change > 0 ? '+' : change < 0 ? '−' : ''}{Math.abs(change).toLocaleString('pl-PL', { maximumFractionDigits: 1 })} kg w zakresie</span>
	{/if}
</div>

<div class="chart" bind:clientWidth={width}>
	{#if points.length === 0}
		<p class="muted empty">Brak pomiarów w tym zakresie.</p>
	{:else}
		<svg
			{width}
			{height}
			role="img"
			aria-label="Waga w czasie"
			onpointermove={onMove}
			onpointerleave={() => (hover = null)}
		>
			{#each yTicks as v (v)}
				<line class="grid" x1={m.left} x2={m.left + innerW} y1={y(v)} y2={y(v)} />
				<text class="axis" x={m.left - 6} y={y(v)} dy="0.32em" text-anchor="end">{v}</text>
			{/each}
			{#each xTicks as ms, i (i)}
				<text
					class="axis"
					x={x(ms)}
					y={height - 6}
					text-anchor={i === 0 ? 'start' : i === xTicks.length - 1 ? 'end' : 'middle'}>{fmtDate(ms)}</text
				>
			{/each}

			{#if goal != null}
				<line class="goal" x1={m.left} x2={m.left + innerW} y1={y(goal)} y2={y(goal)} />
				<text class="axis" x={m.left + 4} y={y(goal) - 5}>cel {goal} kg</text>
			{/if}

			<path class="gap" d={paths.gaps} />
			<path class="line" d={paths.solid} />
			<circle class="dot" cx={x(t(points.at(-1)!.date))} cy={y(points.at(-1)!.weight)} r="3.5" />
			{#if points.length <= 60}
				{#each points as p (p.date)}
					<circle class="dot" cx={x(t(p.date))} cy={y(p.weight)} r="2.5" />
				{/each}
			{/if}

			{#if hover != null}
				{@const p = points[hover]}
				<line class="cross" x1={x(t(p.date))} x2={x(t(p.date))} y1={m.top} y2={m.top + innerH} />
				<circle class="focus" cx={x(t(p.date))} cy={y(p.weight)} r="5" />
			{/if}
		</svg>

		{#if hover != null}
			{@const p = points[hover]}
			{@const left = Math.min(Math.max(x(t(p.date)), 60), width - 60)}
			<div class="tip" style:left="{left}px">
				<strong>{p.weight.toFixed(1)} kg</strong>
				<span class="muted">{fmtDate(t(p.date))}</span>
			</div>
		{/if}
	{/if}
</div>

<style>
	.head { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; margin-bottom: 0.5rem; flex-wrap: wrap; }
	.ranges { display: inline-flex; border: 1px solid var(--border); border-radius: 8px; overflow: hidden; }
	.ranges button { background: none; border: none; border-radius: 0; color: var(--text-3); padding: 0.3rem 0.7rem; font-size: 0.8rem; cursor: pointer; }
	.ranges button.active { background: var(--border); color: var(--text-1); }
	.chart { position: relative; width: 100%; }
	svg { display: block; overflow: visible; touch-action: pan-y; }
	.grid { stroke: var(--grid); stroke-width: 1; }
	.axis { fill: var(--text-3); font-size: 11px; font-variant-numeric: tabular-nums; }
	.line { fill: none; stroke: var(--neutral); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
	.gap { fill: none; stroke: var(--neutral); stroke-width: 1.5; stroke-dasharray: 3 4; opacity: 0.6; }
	.dot { fill: var(--neutral); }
	.focus { fill: var(--neutral); stroke: var(--surface); stroke-width: 2; }
	.cross { stroke: var(--border-strong); stroke-width: 1; }
	.goal { stroke: var(--text-2); stroke-width: 1.5; stroke-dasharray: 4 3; }
	.tip {
		position: absolute; top: 0; transform: translateX(-50%);
		background: var(--bg); border: 1px solid var(--border-strong); border-radius: 8px;
		padding: 0.35rem 0.55rem; font-size: 0.8rem; pointer-events: none;
		display: flex; flex-direction: column; white-space: nowrap;
	}
	.muted { color: var(--text-3); font-size: 0.85rem; }
	.empty { padding: 2rem 0; text-align: center; }
</style>
