<script lang="ts">
	/** Uniwersalny wykres SVG dla metryk z Google Fit (słupki albo linia z opcjonalnym zakresem min–maks / drugą serią). */
	import { dayName, num } from './format';

	export interface FitnessPoint {
		date: string;
		value: number;
		min?: number | null;
		max?: number | null;
		value2?: number | null;
	}

	let {
		points,
		kind = 'bar',
		unit = '',
		color = 'var(--neutral)',
		digits = 0,
		label2 = ''
	}: {
		points: FitnessPoint[];
		kind?: 'bar' | 'line';
		unit?: string;
		color?: string;
		digits?: number;
		label2?: string;
	} = $props();

	const valid = $derived(points.filter((p) => Number.isFinite(p.value)));
	const avg = $derived(valid.length ? valid.reduce((s, p) => s + p.value, 0) / valid.length : null);
	const latest = $derived(valid.at(-1) ?? null);

	let width = $state(340);
	const H = 190;
	const m = { top: 14, right: 8, bottom: 22, left: 42 };
	const base = H - m.bottom;
	const W = $derived(Math.max(100, width - m.left - m.right));

	const bounds = $derived.by(() => {
		if (!valid.length) return { lo: 0, hi: 1, ticks: [0, 1] };
		const allVals: number[] = [];
		for (const p of valid) {
			allVals.push(p.value);
			if (p.min != null && Number.isFinite(p.min)) allVals.push(p.min);
			if (p.max != null && Number.isFinite(p.max)) allVals.push(p.max);
			if (p.value2 != null && Number.isFinite(p.value2)) allVals.push(p.value2);
		}
		const rawMax = Math.max(...allVals);
		const rawMin = Math.min(...allVals);
		if (kind === 'bar') {
			const max = Math.max(rawMax, 1);
			const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000, 10000].find((s) => max / s <= 4) ?? Math.ceil(max / 4);
			const hi = Math.ceil((max * 1.05) / step) * step;
			const ticks = Array.from({ length: Math.round(hi / step) + 1 }, (_, i) => i * step);
			return { lo: 0, hi: hi || 1, ticks };
		}
		const span = Math.max(rawMax - rawMin, Math.max(1, rawMax * 0.05));
		const pad = span * 0.15;
		const lo = Math.max(0, Math.floor((rawMin - pad) * 10) / 10);
		const hi = Math.ceil((rawMax + pad) * 10) / 10;
		const mid = Math.round(((lo + hi) / 2) * 10) / 10;
		return { lo, hi: hi > lo ? hi : lo + 1, ticks: [lo, mid, hi] };
	});

	const y = $derived((v: number) => base - ((v - bounds.lo) / (bounds.hi - bounds.lo)) * (base - m.top));
	const slot = $derived(valid.length ? W / valid.length : W);
	const barW = $derived(Math.min(28, Math.max(2, slot - (valid.length > 30 ? 1 : 2))));
	const xAt = $derived((i: number) =>
		kind === 'bar'
			? m.left + (i + 0.5) * slot
			: valid.length <= 1
				? m.left + W / 2
				: m.left + (i / (valid.length - 1)) * W
	);

	const linePath = $derived(valid.map((p, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(''));
	const line2Path = $derived.by(() => {
		let d = '';
		let pen = false;
		valid.forEach((p, i) => {
			if (p.value2 == null || !Number.isFinite(p.value2)) return void (pen = false);
			d += `${pen ? 'L' : 'M'}${xAt(i).toFixed(1)},${y(p.value2).toFixed(1)}`;
			pen = true;
		});
		return d;
	});
	const bandPath = $derived.by(() => {
		const pts = valid.map((p, i) => ({ i, min: p.min, max: p.max })).filter((p) => p.min != null && p.max != null && Number.isFinite(p.min) && Number.isFinite(p.max));
		if (pts.length < 2) return '';
		const top = pts.map((p, k) => `${k === 0 ? 'M' : 'L'}${xAt(p.i).toFixed(1)},${y(p.max!).toFixed(1)}`).join('');
		const bot = [...pts].reverse().map((p) => `L${xAt(p.i).toFixed(1)},${y(p.min!).toFixed(1)}`).join('');
		return `${top}${bot}Z`;
	});

	let picked = $state<number | null>(null);
	$effect(() => {
		void valid;
		picked = null;
	});
	const active = $derived(picked == null ? null : (valid[picked] ?? null));
	const every = $derived(valid.length <= 7 ? 1 : valid.length <= 30 ? Math.ceil(valid.length / 5) : Math.ceil(valid.length / 5));

	function point(e: PointerEvent) {
		if (!valid.length) return;
		if (e.type === 'pointermove' && e.pointerType !== 'mouse' && !e.buttons) return;
		const relX = e.clientX - (e.currentTarget as Element).getBoundingClientRect().left - m.left;
		const idx = kind === 'bar' ? Math.floor(relX / slot) : Math.round((relX / W) * (valid.length - 1));
		picked = Math.min(valid.length - 1, Math.max(0, idx));
	}
	const fmtVal = (v: number) => `${num(v, digits)}${unit ? ` ${unit}` : ''}`;
</script>

{#if valid.length}
	<div class="read">
		{#if active}
			<p>
				<b>{dayName(active.date)}</b>:
				<strong>{fmtVal(active.value)}</strong>
				{#if active.value2 != null && Number.isFinite(active.value2)}
					/ <strong>{fmtVal(active.value2)}</strong>
				{/if}
				{#if active.min != null && active.max != null}
					<span class="muted">({num(active.min, digits)}–{num(active.max, digits)} {unit})</span>
				{/if}
			</p>
		{:else}
			<p>
				{#if kind === 'bar'}
					Średnio <strong>{fmtVal(avg!)}</strong> <span class="muted">({valid.length} {valid.length === 1 ? 'dzień' : 'dni'})</span>
				{:else if latest}
					Ostatni: <strong>{fmtVal(latest.value)}</strong>{#if latest.value2 != null && Number.isFinite(latest.value2)} / <strong>{fmtVal(latest.value2)}</strong>{/if}
					<span class="muted">· śr. {fmtVal(avg!)}</span>
				{/if}
			</p>
		{/if}
		{#if label2}<span class="muted">{label2}</span>{/if}
	</div>

	<div bind:clientWidth={width} style:--c={color}>
		<svg {width} height={H} role="img" onpointerdown={point} onpointermove={point} onpointerleave={() => (picked = null)}>
			{#each bounds.ticks as t (t)}
				{@const ty = y(t)}
				<line class="grid" x1={m.left} x2={width - m.right} y1={ty} y2={ty} />
				<text class="axis" x={m.left - 6} y={ty} dy=".32em" text-anchor="end">{num(t, digits)}</text>
			{/each}

			{#if kind === 'bar'}
				{#each valid as p, i (p.date)}
					{@const topY = y(p.value)}
					<rect
						class="bar"
						class:sel={picked === i}
						x={xAt(i) - barW / 2}
						y={topY}
						width={barW}
						height={Math.max(1, base - topY)}
						rx="2"
					/>
				{/each}
				{#if avg != null}
					<line class="avg" x1={m.left} x2={width - m.right} y1={y(avg)} y2={y(avg)} />
				{/if}
			{:else}
				{#if bandPath}
					<path class="band" d={bandPath} />
				{/if}
				<path class="line" d={linePath} />
				{#if line2Path}
					<path class="line2" d={line2Path} />
				{/if}
				{#each valid as p, i (p.date)}
					<circle class="dot" class:sel={picked === i} cx={xAt(i)} cy={y(p.value)} r={picked === i ? 4.5 : valid.length <= 35 ? 2.6 : 1.6} />
					{#if p.value2 != null && Number.isFinite(p.value2)}
						<circle class="dot2" class:sel={picked === i} cx={xAt(i)} cy={y(p.value2)} r={picked === i ? 4 : 2.2} />
					{/if}
				{/each}
			{/if}

			{#each valid as p, i (p.date)}
				{#if i === 0 || i === valid.length - 1 || i % every === 0}
					<text class="axis" x={xAt(i)} y={H - 5} text-anchor="middle">{p.date.slice(5)}</text>
				{/if}
			{/each}
		</svg>
	</div>
{/if}

<style>
	.read { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 0.4rem; min-height: 1.8rem; margin-bottom: 0.4rem; font-size: 0.86rem; color: var(--text-2); font-variant-numeric: tabular-nums; }
	.read p { margin: 0; }
	.read b, .read strong { color: var(--text-1); }
	.muted { color: var(--text-3); font-size: 0.78rem; }
	svg { display: block; touch-action: pan-y; cursor: crosshair; }
	.grid { stroke: var(--grid); stroke-width: 1; }
	.axis { fill: var(--text-3); font-size: 10.5px; font-variant-numeric: tabular-nums; }
	.bar { fill: var(--c); opacity: 0.82; }
	.bar.sel { opacity: 1; filter: brightness(1.15); }
	.avg { stroke: var(--text-3); stroke-width: 1.25; stroke-dasharray: 4 3; opacity: 0.7; }
	.band { fill: var(--c); opacity: 0.16; }
	.line { fill: none; stroke: var(--c); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
	.line2 { fill: none; stroke: var(--text-2); stroke-width: 1.6; stroke-dasharray: 4 3; stroke-linejoin: round; }
	.dot { fill: var(--c); }
	.dot.sel { stroke: var(--text-1); stroke-width: 1.5; }
	.dot2 { fill: var(--text-2); }
</style>
