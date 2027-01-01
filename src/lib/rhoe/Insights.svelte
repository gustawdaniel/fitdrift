<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import MacroHourChart from '../components/MacroHourChart.svelte';
	import WeekdayHeatmap from '../components/WeekdayHeatmap.svelte';
	import WeightChart from '../components/WeightChart.svelte';
	import { DAY_PARTS, type WeekdayPatterns } from '../patterns';
	import { useUi } from './msgs';
	import Sheet from './Sheet.svelte';

	interface Day { date: string; kcal: number; protein: number; carbs: number; fat: number; entries: number }
	interface Hour { hour: number; protein: number; carbs: number; fat: number; kcal: number; entries: number }
	interface Data {
		today: string;
		days: number;
		ranges: readonly number[];
		series: Day[];
		byHour: { hours: Hour[]; days: number; untimed: number };
		patterns: WeekdayPatterns;
		weights: { date: string; weight: number | null }[];
		settings: { budget_kcal: number; protein_min_g: number | null; carbs_max_g: number | null; fat_max_g: number | null; goal_weight: number | null };
	}
	let { data }: { data: Data } = $props();
	const ui = useUi();
	const t = $derived(ui().t);
	const num = $derived(ui().num);

	type Key = 'kcal' | 'protein' | 'carbs' | 'fat';
	const TABS = $derived([
		{ key: 'kcal', name: t.energy, unit: 'kcal', target: data.settings.budget_kcal, min: false },
		{ key: 'protein', name: t.protein, unit: 'g', target: data.settings.protein_min_g, min: true },
		{ key: 'carbs', name: t.carbs, unit: 'g', target: data.settings.carbs_max_g, min: false },
		{ key: 'fat', name: t.fat, unit: 'g', target: data.settings.fat_max_g, min: false }
	] as { key: Key; name: string; unit: string; target: number | null; min: boolean }[]);
	let key = $state<Key>('kcal');
	const tab = $derived(TABS.find((x) => x.key === key)!);

	// dziś jeszcze trwa, a dzień bez wpisów to brak danych: żaden z nich nie wchodzi do średniej
	const closed = $derived(data.series.filter((d) => d.entries > 0 && d.date !== data.today));
	const avg = $derived(closed.length ? closed.reduce((s, d) => s + d[key], 0) / closed.length : null);
	const within = $derived(tab.target == null ? 0 : closed.filter((d) => (tab.min ? d[key] >= tab.target! : d[key] <= tab.target!)).length);

	let picked = $state<string | null>(null);
	const at = $derived(data.series.findIndex((d) => d.date === picked));
	const day = $derived(at < 0 ? null : data.series[at]);

	let width = $state(340);
	const H = 220;
	const m = { top: 18, right: 4, bottom: 24, left: 38 };
	const W = $derived(Math.max(100, width - m.left - m.right));
	const slot = $derived(W / data.series.length);
	const bar = $derived(Math.min(34, Math.max(2, slot - (data.series.length > 30 ? 1 : 2))));
	const step = $derived.by(() => {
		const max = Math.max(tab.target ?? 0, ...data.series.map((d) => d[key]), 1);
		return [10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000].find((s) => max / s <= 4) ?? 5000;
	});
	const top = $derived(Math.ceil((Math.max(tab.target ?? 0, ...data.series.map((d) => d[key]), 1) * 1.02) / step) * step);
	const base = H - m.bottom;
	const y = $derived((v: number) => base - (v / top) * (base - m.top));
	const x = $derived((i: number) => m.left + i * slot + (slot - bar) / 2);
	const every = $derived(data.series.length <= 7 ? 1 : data.series.length <= 30 ? 7 : 21);
	const tick = (date: string) => `${Number(date.slice(8))}.${date.slice(5, 7)}`;

	/** Kalorie dzielą się jak na tarczy: energia z białka, węgli i tłuszczu. Reszta bez makro jest szara. */
	function parts(d: Day): { c: string; from: number; to: number }[] {
		if (key !== 'kcal') return [{ c: `var(--${key})`, from: 0, to: d[key] }];
		const e = [d.protein * 4, d.carbs * 4, d.fat * 9];
		const k = d.kcal / Math.max(d.kcal, e[0] + e[1] + e[2], 1);
		let sum = 0;
		const out = ['var(--protein)', 'var(--carbs)', 'var(--fat)'].map((c, i) => ({ c, from: sum, to: (sum += e[i] * k) }));
		if (d.kcal - sum > d.kcal * 0.02) out.push({ c: 'var(--text-3)', from: sum, to: d.kcal });
		return out.filter((p) => p.to > p.from);
	}
	function point(e: PointerEvent) {
		if (e.type === 'pointermove' && e.pointerType !== 'mouse' && !e.buttons) return;
		const box = (e.currentTarget as Element).getBoundingClientRect();
		const i = Math.floor((e.clientX - box.left - m.left) / slot);
		picked = data.series[Math.min(data.series.length - 1, Math.max(0, i))].date;
	}
	function keys(e: KeyboardEvent) {
		const n = data.series.length;
		const to = { ArrowLeft: at < 0 ? n - 1 : at - 1, ArrowRight: at < 0 ? n - 1 : at + 1, Home: 0, End: n - 1 }[e.key];
		if (e.key === 'Escape') picked = null;
		if (to == null) return;
		e.preventDefault();
		picked = data.series[Math.min(n - 1, Math.max(0, to))].date;
	}
	const spoken = $derived(day ? `${ui().day(day.date, data.today)}: ${day.entries ? `${num(day[key])} ${tab.unit}` : t.noEntries}` : avg == null ? t.noEntries : `${t.average} ${num(avg)} ${tab.unit}`);

	type Open = 'hours' | 'week' | 'weight';
	// stare adresy /charts#patterns i /charts#weight dalej trafiają w swoje miejsce
	const hash = page.url.hash;
	let open = $state<Open | null>(hash === '#patterns' ? 'week' : hash === '#weight' ? 'weight' : null);
	const busiest = $derived.by(() => {
		const all = data.byHour.hours.reduce((s, h) => s + h.kcal, 0);
		if (!all) return null;
		const sums = DAY_PARTS.map((p) => ({ key: p.key, v: data.byHour.hours.filter((h) => h.hour >= p.from && h.hour < p.to).reduce((s, h) => s + h.kcal, 0) }));
		const best = sums.reduce((a, b) => (b.v > a.v ? b : a));
		return `${t.mostly[best.key]}, ${num((best.v / all) * 100)}% ${t.ofEnergy}`;
	});
	const weekly = $derived.by(() => {
		const c = data.patterns.conclusions[0];
		if (!c) return data.patterns.enough_data ? t.noPattern : t.tooFewDays;
		const part = c.part ? ` ${t.mostlyLow[c.part]}` : '';
		return `${t.weekdays[c.weekday]}${part}: ${num(Math.abs(c.diff_kcal))} kcal ${c.diff_kcal > 0 ? t.moreThan : t.lessThan}`;
	});
	const when = (date: string) => {
		const d = ui().day(date, data.today);
		return d === t.today || d === t.yesterday ? d.toLowerCase() : d;
	};
	const weight = $derived(data.weights.filter((w) => w.weight != null).at(-1));
	const rows = $derived([
		{ id: 'hours', name: t.timesOfDay, fact: busiest ?? t.noEntries },
		{ id: 'week', name: t.week, fact: weekly },
		{ id: 'weight', name: t.weight, fact: weight ? `${num(weight.weight, 1)} kg, ${when(weight.date)}` : t.noEntries }
	] as { id: Open; name: string; fact: string }[]);
</script>

<svelte:head><title>FitDrift — {t.insights}</title></svelte:head>

<main class="rh-page">
	<header class="rh-head">
		<h1>{t.insights}</h1>
		<nav aria-label={t.range}>
			{#each data.ranges as n (n)}
				<a href="/charts?n={n}" aria-current={data.days === n ? 'true' : undefined} data-sveltekit-noscroll data-sveltekit-replacestate>{n} {t.daysShort}</a>
			{/each}
		</nav>
	</header>

	<section class="rh-pane main">
		<div class="tabs" role="group" aria-label={t.whatToShow}>
			{#each TABS as x (x.key)}
				<button aria-pressed={key === x.key} style:--c="var(--{x.key === 'kcal' ? 'text-1' : x.key})" onclick={() => (key = x.key)}>{x.name}</button>
			{/each}
		</div>

		<div class="read">
			<div>
				<p class="what">{day ? ui().day(day.date, data.today) : t.average}{#if day && avg != null}<span class="mean"> {t.meanShort} {num(avg)}</span>{/if}</p>
				<p class="big">{#if day && !day.entries}<span class="none">{t.noEntries}</span>{:else}<span class="rh-num">{num(day ? day[key] : avg)}</span> <small>{tab.unit}</small>{/if}</p>
			</div>
			{#if day}
				<button class="rh-btn" onclick={() => goto(day.date === data.today ? '/' : `/?d=${day.date}`)}>{t.openDay}</button>
			{/if}
		</div>

		<div class="plot" bind:clientWidth={width}>
			<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
			<svg {width} height={H} tabindex="0" role="slider" aria-label="{tab.name}, {data.days} {t.daysShort}" aria-valuemin={0} aria-valuemax={data.series.length - 1} aria-valuenow={at < 0 ? data.series.length - 1 : at} aria-valuetext={spoken} onpointerdown={point} onpointermove={point} onfocus={() => (picked ??= data.today)} onkeydown={keys}>
				{#each Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step) as v (v)}
					<line class="grid" x1={m.left} x2={m.left + W} y1={y(v)} y2={y(v)} />
					<text x={m.left - 7} y={y(v)} dy=".34em" text-anchor="end">{num(v)}</text>
				{/each}
				{#each data.series as d, i (d.date)}
					<g class:dim={day && day !== d} class:now={d.date === data.today}>
						{#if d.entries}
							{#each parts(d) as p, j (p.c)}
								<rect x={x(i)} width={bar} y={y(p.to)} height={Math.max(0.5, y(p.from) - y(p.to) - (j ? 1.5 : 0))} rx={Math.min(2.5, bar / 3)} style:--c={p.c} />
							{/each}
						{:else}
							<circle cx={x(i) + bar / 2} cy={base - 4} r={Math.min(2, bar / 2)} />
						{/if}
					</g>
					{#if (data.series.length - 1 - i) % every === 0}
						<text x={Math.min(x(i) + bar / 2, width - 14)} y={H - 6} text-anchor="middle">{tick(d.date)}</text>
					{/if}
				{/each}
				{#if tab.target != null}
					<line class="goal" x1={m.left} x2={m.left + W} y1={y(tab.target)} y2={y(tab.target)} />
					<text class="goal-t" x={m.left + W} y={y(tab.target) - 6} text-anchor="end">{t.goal} {num(tab.target)}</text>
				{/if}
			</svg>
		</div>

		<p class="legend">
			{#if key === 'kcal'}
				{#each ['protein', 'carbs', 'fat'] as const as k (k)}<span><i style:background="var(--{k})"></i>{t[k]}</span>{/each}
			{/if}
			<span><i class="gap"></i>{t.noEntries}</span>
		</p>
		{#if tab.target != null && closed.length}
			<p class="rh-text">{tab.min ? t.atLeast : t.atMost} {num(tab.target)} {tab.unit}: {within} {t.outOf} {closed.length} {t.daysOf}</p>
		{/if}
	</section>

	<section class="rh-pane">
		<ul class="rh-list">
			{#each rows as r (r.id)}
				<li><button class="row" onclick={() => (open = r.id)}><span><b>{r.name}</b><small>{r.fact}</small></span><ChevronRight size={20} /></button></li>
			{/each}
		</ul>
	</section>
</main>

{#if open}
	<Sheet title={rows.find((r) => r.id === open)!.name} onClose={() => (open = null)}>
		{#if open === 'hours'}
			{#if data.byHour.days}<MacroHourChart hours={data.byHour.hours} />{:else}<p class="rh-text">{t.noEntries}</p>{/if}
		{:else if open === 'week'}<WeekdayHeatmap patterns={data.patterns} more={t.showing} />
		{:else}<WeightChart weights={data.weights} goal={data.settings.goal_weight} />{/if}
	</Sheet>
{/if}

<style>
	nav { display: flex; }
	nav a { display: grid; place-items: center; min-height: 44px; padding: 0 0.7rem; color: var(--text-3); text-decoration: none; font-size: 0.88rem; }
	nav a[aria-current] { color: var(--kcal); box-shadow: inset 0 -2px var(--kcal); }
	section { padding: 0.9rem 1rem; margin-top: 0.75rem; }
	.tabs { display: grid; grid-template-columns: repeat(4, 1fr); gap: 0.35rem; }
	.tabs button { min-height: 44px; padding: 0 0.2rem; border: 0; border-radius: 10px; background: none; color: var(--text-2); font: inherit; font-size: 0.9rem; cursor: pointer; }
	.tabs button[aria-pressed='true'] { background: var(--face-on); color: var(--c); }
	.read { display: flex; align-items: end; justify-content: space-between; min-height: 4.6rem; margin-top: 0.6rem; }
	.read p { margin: 0; }
	.what { color: var(--text-2); font-size: 0.9rem; }
	.mean { margin-left: 0.6rem; color: var(--text-3); }
	.big { font-size: 2.3rem; line-height: 1.25; }
	.big small { font-size: 1rem; color: var(--text-2); }
	.none { font-size: 1.3rem; color: var(--text-2); }
	.plot { margin-top: 0.4rem; }
	/* wybrany dzień jest wskaźnikiem fokusu */
	svg, svg:focus-visible { display: block; outline: none !important; touch-action: pan-y; cursor: pointer; }
	text { fill: var(--text-2); font-size: 12px; font-variant-numeric: tabular-nums; }
	.grid { stroke: var(--grid); }
	rect { fill: color-mix(in srgb, var(--c) 86%, var(--bg)); }
	circle { fill: var(--text-3); }
	g.now rect { opacity: 0.6; }
	g.dim { opacity: 0.5; }
	.goal { stroke: var(--text-1); stroke-width: 1.5; stroke-dasharray: 5 4; }
	.goal-t { fill: var(--text-1); paint-order: stroke; stroke: var(--bg); stroke-width: 4px; }
	.legend { display: flex; flex-wrap: wrap; gap: 0.3rem 1rem; margin: 0.5rem 0 0.4rem; color: var(--text-2); font-size: 0.82rem; }
	.legend span { display: inline-flex; align-items: center; gap: 0.4rem; }
	i { width: 9px; height: 9px; border-radius: 2px; }
	i.gap { width: 4px; height: 4px; border-radius: 50%; background: var(--text-3); }
	section:last-child { padding: 0.2rem 1rem; }
	.row { display: flex; align-items: center; justify-content: space-between; width: 100%; min-height: 60px; padding: 0.5rem 0; border: 0; background: none; color: var(--text-1); font: inherit; text-align: left; cursor: pointer; }
	.row b { display: block; font-weight: inherit; }
	.row small { color: var(--text-2); font: 1.02rem/1.3 var(--sentence); }
</style>
