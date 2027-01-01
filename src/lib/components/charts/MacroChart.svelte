<script lang="ts">
	/** Kalorie i makra na jednym wykresie. Legenda włącza i wyłącza serie; jedno makro samo pokazuje gramy i swój cel. */
	import { energyOf } from '../../chartData';
	import { dayName, MACROS, num, type MacroKey } from './format';

	interface Day { date: string; kcal: number; protein: number; carbs: number; fat: number; entries: number }
	let {
		series,
		today,
		targets,
		onOpen
	}: {
		series: Day[];
		today: string;
		targets: Record<'kcal' | MacroKey, number | null>;
		onOpen: (date: string) => void;
	} = $props();

	let on = $state<Record<MacroKey, boolean>>({ protein: true, carbs: true, fat: true });
	let trend = $state(true);
	const shown = $derived(MACROS.filter((m) => on[m.key]));
	const all = $derived(shown.length === 3);
	const solo = $derived(shown.length === 1 ? shown[0] : null);
	const unit = $derived(solo ? 'g' : 'kcal');
	const target = $derived(all ? targets.kcal : solo ? targets[solo.key] : null);
	function toggle(k: MacroKey) {
		// wyłączenie ostatniego makra zostawiłoby pusty wykres, więc wraca całość
		if (solo?.key === k) on = { protein: true, carbs: true, fat: true };
		else on[k] = !on[k];
	}

	function parts(d: Day): { key: MacroKey | 'rest'; v: number }[] {
		if (solo) return [{ key: solo.key, v: d[solo.key] }];
		const e = energyOf(d.kcal, d.protein, d.carbs, d.fat);
		const out: { key: MacroKey | 'rest'; v: number }[] = shown.map((m) => ({ key: m.key, v: e[m.key] }));
		if (all && e.rest > d.kcal * 0.02) out.push({ key: 'rest', v: e.rest });
		return out;
	}
	const rows = $derived(
		series.map((d) => {
			let sum = 0;
			const segs = d.entries ? parts(d).map((p) => ({ ...p, from: sum, to: (sum += p.v) })) : [];
			return { d, segs, total: all ? d.kcal : sum };
		})
	);
	const hasRest = $derived(rows.some((r) => r.segs.some((s) => s.key === 'rest')));
	// dziś jeszcze trwa, a dzień bez wpisów to brak danych
	const closed = $derived(rows.filter((r) => r.d.entries > 0 && r.d.date !== today));
	const mean = (list: { total: number }[]) => (list.length ? list.reduce((s, r) => s + r.total, 0) / list.length : null);
	const avg = $derived(mean(closed));

	let width = $state(340);
	const H = 260;
	const m = { top: 20, right: 4, bottom: 24, left: 38 };
	const base = H - m.bottom;
	const W = $derived(Math.max(100, width - m.left - m.right));
	const slot = $derived(W / series.length);
	const bar = $derived(Math.min(34, Math.max(1.5, slot - (series.length > 30 ? 1 : 2))));
	const max = $derived(Math.max(target ?? 0, ...rows.map((r) => r.total), 1));
	const step = $derived([10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000].find((s) => max / s <= 5) ?? 5000);
	const top = $derived(Math.ceil((max * 1.02) / step) * step);
	const y = $derived((v: number) => base - (v / top) * (base - m.top));
	const mid = $derived((i: number) => m.left + (i + 0.5) * slot);
	const every = $derived(series.length <= 7 ? 1 : series.length <= 30 ? 7 : 21);

	/** Średnia z ostatnich 7 dni, liczona tylko z dni z wpisami; mniej niż 3 takie dni = przerwa w linii. */
	const line = $derived.by(() => {
		let path = '';
		let pen = false;
		rows.forEach((r, i) => {
			const v = r.d.date === today ? null : mean(rows.slice(Math.max(0, i - 6), i + 1).filter((x) => x.d.entries > 0));
			const enough = rows.slice(Math.max(0, i - 6), i + 1).filter((x) => x.d.entries > 0).length >= 3;
			if (v == null || !enough) return void (pen = false);
			path += `${pen ? 'L' : 'M'}${mid(i).toFixed(1)},${y(v).toFixed(1)}`;
			pen = true;
		});
		return path;
	});

	let picked = $state<number | null>(null);
	$effect(() => {
		void series;
		picked = null;
	});
	const day = $derived(picked == null ? null : (rows[picked] ?? null));
	const clamp = (i: number) => Math.min(series.length - 1, Math.max(0, i));
	function point(e: PointerEvent) {
		if (e.type === 'pointermove' && e.pointerType !== 'mouse' && !e.buttons) return;
		picked = clamp(Math.floor((e.clientX - (e.currentTarget as Element).getBoundingClientRect().left - m.left) / slot));
	}
	function keys(e: KeyboardEvent) {
		const at = picked ?? series.length - 1;
		const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: series.length - 1 }[e.key];
		if (to == null) return;
		e.preventDefault();
		picked = clamp(to);
	}
	const what = $derived(all ? 'kcal' : solo ? `g ${solo.of}` : `kcal z ${shown.map((s) => s.of).join(' i ')}`);
</script>

<div class="read">
	<div>
		<p class="cap">{day ? dayName(day.d.date) : 'Średnio dziennie'}{#if day && avg != null}<span> średnio {num(avg)}</span>{/if}</p>
		<p class="big">{#if day && !day.d.entries}<small>brak wpisów</small>{:else}{num(day ? day.total : avg)} <small>{what}</small>{/if}</p>
	</div>
	{#if day}<button type="button" onclick={() => onOpen(day.d.date)}>Otwórz dzień</button>{/if}
</div>

<div class="plot" bind:clientWidth={width}>
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<svg {width} height={H} tabindex="0" role="slider" aria-label="Kalorie i makra, ostatnie {series.length} dni" aria-valuemin={0} aria-valuemax={series.length - 1} aria-valuenow={picked ?? series.length - 1} aria-valuetext={day ? `${day.d.date}: ${day.d.entries ? `${num(day.total)} ${what}` : 'brak wpisów'}` : `średnio ${num(avg)} ${what}`} onpointerdown={point} onpointermove={point} onfocus={() => (picked ??= series.length - 1)} onkeydown={keys}>
		{#each Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step) as v (v)}
			<line class="grid" x1={m.left} x2={m.left + W} y1={y(v)} y2={y(v)} />
			<text x={m.left - 7} y={y(v)} dy=".34em" text-anchor="end">{num(v)}</text>
		{/each}
		<g class="glow">
			{#each rows as r, i (r.d.date)}
				<g class:dim={day && day !== r} class:now={r.d.date === today}>
					{#each r.segs as s, j (s.key)}
						<rect class={s.key} x={mid(i) - bar / 2} width={bar} y={y(s.to)} height={Math.max(0.5, y(s.from) - y(s.to) - (j ? 1.5 : 0))} rx={Math.min(2.5, bar / 3)} />
					{:else}
						<circle cx={mid(i)} cy={base - 4} r={Math.min(2, bar / 2)} />
					{/each}
				</g>
			{/each}
		</g>
		{#each series as d, i (d.date)}
			{#if (series.length - 1 - i) % every === 0}<text x={Math.min(mid(i), width - 15)} y={H - 6} text-anchor="middle">{Number(d.date.slice(8))}.{d.date.slice(5, 7)}</text>{/if}
		{/each}
		{#if trend && line}<path class="halo" d={line} /><path class="trend" d={line} />{/if}
		{#if target != null}
			<line class="goal" x1={m.left} x2={m.left + W} y1={y(target)} y2={y(target)} />
			<text class="goal-t" x={m.left + W} y={y(target) - 6} text-anchor="end">cel {num(target)} {unit}</text>
		{/if}
	</svg>
</div>

<div class="legend" role="group" aria-label="Co pokazać">
	{#each MACROS as mc (mc.key)}
		<button type="button" aria-pressed={on[mc.key]} onclick={() => toggle(mc.key)}><i style:--c="var(--{mc.key})"></i>{mc.label}</button>
	{/each}
	<button type="button" aria-pressed={trend} onclick={() => (trend = !trend)}><i class="line"></i>Średnia 7 dni</button>
</div>
<p class="note">Dotknij legendy, by coś ukryć. Jedno makro samo pokazuje gramy i swój cel. Kropka to dzień bez wpisów{hasRest ? ', szare to kalorie bez podanych makr' : ''}.</p>

<style>
	p { margin: 0; }
	.read { display: flex; align-items: end; justify-content: space-between; gap: 0.5rem; min-height: 4.2rem; }
	.cap { color: var(--text-2); font-size: 0.85rem; }
	.cap span { margin-left: 0.5rem; color: var(--text-3); }
	.big { font-size: 2rem; line-height: 1.25; font-variant-numeric: tabular-nums; }
	.big small { font-size: 0.95rem; color: var(--text-2); }
	.read button { flex: none; min-height: 44px; }
	svg { display: block; touch-action: pan-y; cursor: pointer; }
	svg, svg:focus-visible { outline: none !important; } /* wybrany dzień jest wskaźnikiem fokusu */
	text { fill: var(--text-2); font-size: 12px; font-variant-numeric: tabular-nums; }
	.grid { stroke: var(--grid); }
	.glow { filter: var(--mark-glow, none); }
	.protein { fill: var(--protein); }
	.carbs { fill: var(--carbs); }
	.fat { fill: var(--fat); }
	.rest, circle { fill: var(--text-3); }
	g.now { opacity: 0.6; }
	g.dim { opacity: 0.45; }
	path { fill: none; stroke-linejoin: round; stroke-linecap: round; pointer-events: none; }
	.trend { stroke: var(--text-1); stroke-width: 2; }
	.halo { stroke: var(--bg); stroke-width: 5; opacity: 0.7; }
	.goal { stroke: var(--text-1); stroke-width: 1.5; stroke-dasharray: 5 4; }
	.goal-t { fill: var(--text-1); paint-order: stroke; stroke: var(--bg); stroke-width: 4px; }
	.legend { display: flex; flex-wrap: wrap; gap: 0.4rem; margin-top: 0.6rem; }
	.legend button { display: inline-flex; align-items: center; gap: 0.45rem; min-height: 44px; padding: 0 0.75rem; font-size: 0.85rem; }
	.legend button[aria-pressed='false'] { color: var(--text-3); background: none; text-decoration: line-through; }
	i { width: 11px; height: 11px; border-radius: 3px; background: var(--c); border: 1.5px solid var(--c); box-sizing: border-box; }
	i.line { --c: var(--text-1); height: 3px; border-radius: 2px; }
	[aria-pressed='false'] i { background: none; opacity: 0.6; }
	.note { margin-top: 0.6rem; color: var(--text-3); font-size: 0.75rem; line-height: 1.45; }
</style>
