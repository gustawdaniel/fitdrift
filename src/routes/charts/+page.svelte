<script lang="ts">
	import { goto } from '$app/navigation';
	import FoodFlow from '../../lib/components/charts/FoodFlow.svelte';
	import MacroChart from '../../lib/components/charts/MacroChart.svelte';
	import MacroTriangle from '../../lib/components/charts/MacroTriangle.svelte';
	import MealClock from '../../lib/components/charts/MealClock.svelte';
	import NutrientRose from '../../lib/components/charts/NutrientRose.svelte';
	import YearMap from '../../lib/components/charts/YearMap.svelte';
	import GoalChart from '../../lib/components/GoalChart.svelte';
	import WeightChart from '../../lib/components/WeightChart.svelte';
	import MacroHourChart from '../../lib/components/MacroHourChart.svelte';
	import WeekdayHeatmap from '../../lib/components/WeekdayHeatmap.svelte';
	import Grid from '@lucide/svelte/icons/grid-3x3';
	import Orbit from '@lucide/svelte/icons/orbit';
	import Pill from '@lucide/svelte/icons/pill';
	import Triangle from '@lucide/svelte/icons/triangle';
	import Waypoints from '@lucide/svelte/icons/waypoints';
	import Clock from '@lucide/svelte/icons/clock';
	import CalendarDays from '@lucide/svelte/icons/calendar-days';
	import ChartColumn from '@lucide/svelte/icons/chart-column';
	import Flame from '../../lib/components/KcalIcon.svelte';
	import Beef from '@lucide/svelte/icons/beef';
	import Wheat from '@lucide/svelte/icons/wheat';
	import Droplet from '@lucide/svelte/icons/droplet';
	import Scale from '@lucide/svelte/icons/scale';
	import CircleCheck from '@lucide/svelte/icons/circle-check';

	let { data } = $props();

	type Key = 'kcal' | 'protein' | 'carbs' | 'fat';
	const METRICS = $derived(
		[
			{ key: 'kcal', label: 'Kalorie', icon: Flame, unit: 'kcal', target: data.settings.budget_kcal, kind: 'max' },
			{ key: 'protein', label: 'Białko', icon: Beef, unit: 'g', target: data.settings.protein_min_g, kind: 'min' },
			{ key: 'carbs', label: 'Węglowodany', icon: Wheat, unit: 'g', target: data.settings.carbs_max_g, kind: 'max' },
			{ key: 'fat', label: 'Tłuszcz', icon: Droplet, unit: 'g', target: data.settings.fat_max_g, kind: 'max' }
		] as { key: Key; label: string; icon: typeof Flame; unit: string; target: number | null; kind: 'max' | 'min' }[]
	);

	const logged = $derived(data.series.filter((p) => p.entries > 0));
	const met = (v: number, target: number | null, kind: 'max' | 'min') =>
		target == null || (kind === 'max' ? v <= target : v >= target);
	// dziś niedobór białka to jeszcze nie porażka — liczymy tylko zamknięte dni dla celów „min”
	const judged = (m: (typeof METRICS)[number]) =>
		logged.filter((p) => !(m.kind === 'min' && p.date === data.today && !met(p[m.key], m.target, m.kind)));

	const stats = $derived(
		METRICS.map((m) => {
			const days = judged(m);
			const avg = logged.length ? logged.reduce((s, p) => s + p[m.key], 0) / logged.length : null;
			return {
				...m,
				avg,
				ok: m.target == null ? null : days.filter((p) => met(p[m.key], m.target, m.kind)).length,
				of: days.length
			};
		})
	);
	const allOk = $derived.by(() => {
		const days = logged.filter((p) => p.date !== data.today);
		return {
			ok: days.filter((p) => METRICS.every((m) => met(p[m.key], m.target, m.kind))).length,
			of: days.length
		};
	});

	const targets = $derived({ kcal: data.settings.budget_kcal, protein: data.settings.protein_min_g, carbs: data.settings.carbs_max_g, fat: data.settings.fat_max_g });
	const seriesFor = (key: Key) => data.series.map((p) => ({ date: p.date, value: p[key], entries: p.entries }));
	const openDay = (date: string) => goto(date === data.today ? '/' : data.theme === 'rhoe' ? `/diary/${date}` : `/?d=${date}`);
	const fmt = (n: number | null) => (n == null ? '—' : Math.round(n).toLocaleString('pl-PL'));
</script>

<svelte:head>
	<title>FitDrift — Wykresy</title>
</svelte:head>

<main>
	<header class="page-head">
		<h1><span class="logo"><ChartColumn size={18} strokeWidth={2.25} /></span>Wykresy</h1>
		<nav class="ranges" aria-label="Zakres">
			{#each data.ranges as n (n)}
				<a href="?n={n}" class:active={data.days === n} data-sveltekit-noscroll data-sveltekit-replacestate>{n} dni</a>
			{/each}
		</nav>
	</header>

	<!-- w motywie Rhoe kafelki są w Dzienniku, przy każdym tygodniu -->
	{#if !data.more || !logged.length}
		<section class="card">
			{#if logged.length}
				<div class="stats" title="Liczone tylko dni z wpisami">
					{#each stats as s (s.key)}
						<div>
							<span class="stat-icon {s.key}"><s.icon size={16} /></span>
							{#if s.ok != null}
								<strong>{s.ok}<small>/{s.of}</small></strong>
							{:else}
								<strong>—</strong>
							{/if}
							<span class="muted">śr. {fmt(s.avg)} {s.unit}</span>
						</div>
					{/each}
					<div class="both">
						<span class="stat-icon good"><CircleCheck size={16} /></span>
						<strong>{allOk.ok}<small>/{allOk.of}</small></strong>
						<span class="muted">wszystkie cele</span>
					</div>
				</div>
			{:else}
				<p class="muted">Brak wpisów w ostatnich {data.days} dniach.</p>
			{/if}
		</section>
	{/if}

	{#if data.more}
		<section class="card">
			<h2 class="card-title"><Flame size={17} class="kcal-c" />Kalorie i makra</h2>
			<MacroChart series={data.series} today={data.today} {targets} onOpen={openDay} />
		</section>
		<section class="card">
			<h2 class="card-title"><Grid size={17} />Kalendarz</h2>
			<YearMap days={data.more.year} today={data.today} onOpen={openDay} />
		</section>
		{#if data.more.meals.length}
			<section class="card">
				<h2 class="card-title"><Orbit size={17} />Zegar posiłków</h2>
				<MealClock meals={data.more.meals} today={data.today} days={data.days} />
			</section>
		{/if}
	{/if}

	<section class="card">
		<h2 class="card-title"><Clock size={17} />Pory dnia</h2>
		{#if data.byHour.days > 0}
			<MacroHourChart hours={data.byHour.hours} />
			<p class="note">
				Średnio z {data.byHour.days} {data.byHour.days === 1 ? 'dnia' : 'dni'}{#if data.byHour.untimed}{' · '}{data.byHour.untimed} wpis. bez godziny pominięto{/if}
			</p>
		{:else}
			<p class="muted">Brak wpisów z godziną w tym okresie. Godzina zapisuje się przy dodawaniu posiłku w bieżącym dniu.</p>
		{/if}
	</section>

	<section class="card" id="patterns">
		<h2 class="card-title"><CalendarDays size={17} />Wzorce tygodnia</h2>
		<WeekdayHeatmap patterns={data.patterns} />
	</section>

	{#if data.more}
		{#if data.more.foods.length}
			<section class="card">
				<h2 class="card-title"><Waypoints size={17} />Skąd biorą się kalorie</h2>
				<FoodFlow foods={data.more.foods} days={logged.length} />
			</section>
			<section class="card">
				<h2 class="card-title"><Triangle size={17} />Trójkąt makr</h2>
				<MacroTriangle series={data.series} today={data.today} {targets} onOpen={openDay} />
			</section>
			<section class="card">
				<h2 class="card-title"><Pill size={17} />Witaminy i minerały</h2>
				<NutrientRose nutrients={data.more.nutrients} />
			</section>
		{/if}
	{:else}
		{#each METRICS as m (m.key)}
			<section class="card">
				<h2 class="card-title"><m.icon size={17} class="{m.key}-c" />{m.label}</h2>
				<GoalChart
					series={seriesFor(m.key)}
					target={m.target}
					kind={m.kind}
					unit={m.unit}
					label={m.label}
					selected=""
					today={data.today}
					onSelect={openDay}
				/>
			</section>
		{/each}
	{/if}

	<section class="card" id="weight">
		<h2 class="card-title"><Scale size={17} />Waga</h2>
		<WeightChart weights={data.weights} goal={data.settings.goal_weight} />
	</section>
</main>

<style>
	.card-title :global(.kcal-c) { color: var(--kcal); }
	.card-title :global(.protein-c) { color: var(--protein); }
	.card-title :global(.carbs-c) { color: var(--carbs); }
	.card-title :global(.fat-c) { color: var(--fat); }

	.ranges { display: inline-flex; background: var(--surface); border: 1px solid var(--border); border-radius: 999px; padding: 0.2rem; }
	.ranges a { padding: 0.35rem 0.75rem; border-radius: 999px; color: var(--text-3); text-decoration: none; font-size: 0.82rem; font-variant-numeric: tabular-nums; white-space: nowrap; }
	.ranges a.active { background: var(--surface-2); color: var(--text-1); font-weight: 600; }

	.note { margin: 0.5rem 0 0; color: var(--text-3); font-size: 0.75rem; }
	.stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(92px, 1fr)); gap: 0.5rem; }
	.stats div { background: var(--surface-2); border-radius: 16px; padding: 0.65rem 0.7rem; display: flex; flex-direction: column; gap: 0.15rem; }
	.stats div.both { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--good) 40%, transparent); }
	.stat-icon { width: 1.8rem; height: 1.8rem; border-radius: 50%; display: grid; place-items: center; background: var(--bg); margin-bottom: 0.2rem; }
	.stat-icon.kcal { color: var(--kcal); }
	.stat-icon.protein { color: var(--protein); }
	.stat-icon.carbs { color: var(--carbs); }
	.stat-icon.fat { color: var(--fat); }
	.stat-icon.good { color: var(--good); }
	.stats strong { font-size: 1.35rem; font-variant-numeric: tabular-nums; }
	.stats small { color: var(--text-3); font-size: 0.85rem; font-weight: 400; }
	.stats .muted { font-size: 0.75rem; white-space: nowrap; }
</style>
