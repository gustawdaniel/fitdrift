<script lang="ts">
	import FoodFlow from '../../lib/components/charts/FoodFlow.svelte';
	import MacroChart from '../../lib/components/charts/MacroChart.svelte';
	import MacroTriangle from '../../lib/components/charts/MacroTriangle.svelte';
	import MealClock from '../../lib/components/charts/MealClock.svelte';
	import NutrientRose from '../../lib/components/charts/NutrientRose.svelte';
	import YearMap from '../../lib/components/charts/YearMap.svelte';
	import FitnessChart, { type FitnessPoint } from '../../lib/components/charts/FitnessChart.svelte';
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
	import Activity from '@lucide/svelte/icons/activity';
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
	const fitStats = $derived.by(() => {
		const d = data.fitness.daily;
		const workouts = data.fitness.sessions.filter((s) => s.kind === 'workout');
		const lastFat = [...d].reverse().find((r) => r.body_fat_pct != null)?.body_fat_pct ?? null;
		const sleepAvg = avgOf(d.map((r) => r.sleep_minutes));
		return {
			hasAny: d.length > 0 || workouts.length > 0,
			steps: avgOf(d.map((r) => r.steps)),
			burned: avgOf(d.map((r) => r.calories_expended)),
			activeMin: avgOf(d.map((r) => r.active_minutes)),
			hrAvg: avgOf(d.map((r) => r.hr_avg)),
			sleepH: sleepAvg == null ? null : sleepAvg / 60,
			bodyFat: lastFat,
			workouts: workouts.slice(0, 8),
			workoutCount: workouts.length
		};
	});
	const fmt = (n: number | null) => (n == null ? '—' : Math.round(n).toLocaleString('pl-PL'));
	const fmt1 = (n: number | null) => (n == null ? '—' : n.toLocaleString('pl-PL', { maximumFractionDigits: 1 }));
	const avgOf = (vals: (number | null)[]) => {
		const xs = vals.filter((v): v is number => v != null);
		return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
	};
	const fitCharts = $derived.by(() => {
		const d = data.fitness.daily;
		type Spec = {
			id: string;
			title: string;
			kind: 'bar' | 'line';
			unit: string;
			color: string;
			digits?: number;
			label2?: string;
			points: FitnessPoint[];
		};
		const positive = (fn: (r: (typeof d)[number]) => number | null) =>
			d
				.map((r) => ({ date: r.date, value: fn(r) }))
				.filter((p): p is { date: string; value: number } => typeof p.value === 'number' && Number.isFinite(p.value) && p.value > 0);

		const specs: Spec[] = [
			{ id: 'steps', title: 'Kroki', kind: 'bar', unit: 'kroków', color: 'var(--good)', points: positive((r) => r.steps) },
			{ id: 'burned', title: 'Spalone kalorie', kind: 'bar', unit: 'kcal', color: 'var(--kcal)', points: positive((r) => r.calories_expended) },
			{
				id: 'distance',
				title: 'Dystans',
				kind: 'bar',
				unit: 'km',
				color: 'var(--carbs)',
				digits: 1,
				points: positive((r) => (r.distance_m != null ? Math.round((r.distance_m / 1000) * 10) / 10 : null))
			},
			{ id: 'active', title: 'Minuty aktywności', kind: 'bar', unit: 'min', color: 'var(--protein)', points: positive((r) => r.active_minutes) },
			{ id: 'heart_pts', title: 'Punkty kardio', kind: 'bar', unit: 'pkt', color: 'var(--fat)', digits: 1, points: positive((r) => r.heart_points) },
			{
				id: 'sleep',
				title: 'Sen',
				kind: 'bar',
				unit: 'h',
				color: 'var(--protein)',
				digits: 1,
				points: positive((r) => (r.sleep_minutes != null ? Math.round((r.sleep_minutes / 60) * 10) / 10 : null))
			},
			{ id: 'body_fat', title: 'Tkanka tłuszczowa', kind: 'line', unit: '%', color: 'var(--fat)', digits: 1, points: positive((r) => r.body_fat_pct) },
			{
				id: 'hr',
				title: 'Tętno (śr. i zakres min–maks)',
				kind: 'line',
				unit: 'bpm',
				color: 'var(--kcal)',
				points: d
					.filter((r) => typeof r.hr_avg === 'number' && Number.isFinite(r.hr_avg) && r.hr_avg > 0)
					.map((r) => ({ date: r.date, value: r.hr_avg!, min: r.hr_min, max: r.hr_max }))
			},
			{ id: 'spo2', title: 'Saturacja SpO₂', kind: 'line', unit: '%', color: 'var(--carbs)', digits: 1, points: positive((r) => r.spo2_avg) },
			{
				id: 'bp',
				title: 'Ciśnienie krwi',
				kind: 'line',
				unit: 'mmHg',
				color: 'var(--neutral)',
				label2: 'linia ciągła: skurczowe · przerywana: rozkurczowe',
				points: d
					.filter((r) => typeof r.bp_sys === 'number' && Number.isFinite(r.bp_sys) && r.bp_sys > 0)
					.map((r) => ({ date: r.date, value: r.bp_sys!, value2: r.bp_dia }))
			},
			{ id: 'temp', title: 'Temperatura ciała', kind: 'line', unit: '°C', color: 'var(--fat)', digits: 1, points: positive((r) => r.temp_c) }
		];
		// ukrywamy automatycznie wszystko bez realnych danych (zero pustych wykresów i NaN)
		return specs.filter((s) => s.points.length >= (s.kind === 'line' ? 2 : 1));
	});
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
	{#if data.theme !== 'rhoe' || !logged.length}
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

	<section class="card">
		<h2 class="card-title"><Flame size={17} class="kcal-c" />Kalorie i makra</h2>
		<MacroChart series={data.series} today={data.today} {targets} />
	</section>
	<section class="card">
		<h2 class="card-title"><Grid size={17} />Kalendarz</h2>
		<YearMap days={data.more.year} today={data.today} />
	</section>
	{#if data.more.meals.length}
		<section class="card">
			<h2 class="card-title"><Orbit size={17} />Zegar posiłków</h2>
			<MealClock meals={data.more.meals} today={data.today} days={data.days} />
		</section>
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

	{#if data.more.foods.length}
		<section class="card">
			<h2 class="card-title"><Waypoints size={17} />Skąd biorą się kalorie</h2>
			<FoodFlow foods={data.more.foods} days={logged.length} />
		</section>
		<section class="card">
			<h2 class="card-title"><Triangle size={17} />Trójkąt makr</h2>
			<MacroTriangle series={data.series} year={data.evolution.macros} today={data.today} {targets} />
		</section>
		<section class="card">
			<h2 class="card-title"><Pill size={17} />Witaminy i minerały</h2>
			<NutrientRose nutrients={data.more.nutrients} history={data.evolution.nutrients} from={data.series[0].date} days={data.days} />
		</section>
	{/if}

	<section class="card" id="weight">
		<h2 class="card-title"><Scale size={17} />Waga</h2>
		<WeightChart weights={data.weights} goal={data.settings.goal_weight} />
	</section>

	{#if fitStats.hasAny}
		<section class="card" id="fitness">
			<h2 class="card-title"><Activity size={17} />Google Fit — aktywność i zdrowie</h2>
			<a class="story" href="/charts/activity">Ruch i sen: taśma doby, zegar tygodnia i cała historia →</a>
			<div class="stats">
				{#if fitStats.steps != null}
					<div><strong>{fmt(fitStats.steps)}</strong><span class="muted">śr. kroków / dzień</span></div>
				{/if}
				{#if fitStats.burned != null}
					<div><strong>{fmt(fitStats.burned)}</strong><span class="muted">śr. spalonych kcal</span></div>
				{/if}
				{#if fitStats.activeMin != null}
					<div><strong>{fmt(fitStats.activeMin)} min</strong><span class="muted">śr. aktywności</span></div>
				{/if}
				{#if fitStats.sleepH != null}
					<div><strong>{fmt1(fitStats.sleepH)} h</strong><span class="muted">śr. snu</span></div>
				{/if}
				{#if fitStats.hrAvg != null}
					<div><strong>{fmt(fitStats.hrAvg)} bpm</strong><span class="muted">śr. tętno</span></div>
				{/if}
				{#if fitStats.bodyFat != null}
					<div><strong>{fmt1(fitStats.bodyFat)}%</strong><span class="muted">ostatni % tłuszczu</span></div>
				{/if}
				{#if fitStats.workoutCount > 0}
					<div><strong>{fitStats.workoutCount}</strong><span class="muted">treningów ({data.days} dni)</span></div>
				{/if}
			</div>
			{#if fitStats.workouts.length}
				<ul class="workouts">
					{#each fitStats.workouts as w (w.session_id)}
						<li>
							<span>{w.name || w.activity_name}</span>
							<span class="muted">{w.date} · {w.duration_min} min</span>
						</li>
					{/each}
				</ul>
			{/if}
		</section>

		{#each fitCharts as ch (ch.id)}
			<section class="card" id="fit-{ch.id}">
				<h2 class="card-title"><Activity size={17} />{ch.title}</h2>
				<FitnessChart points={ch.points} kind={ch.kind} unit={ch.unit} color={ch.color} digits={ch.digits} label2={ch.label2} />
			</section>
		{/each}
	{/if}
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
	.story { display: block; margin: 0 0 0.85rem; padding: 0.7rem 0.9rem; border-radius: 14px; background: var(--surface-2); color: var(--text-1); text-decoration: none; font-size: 0.88rem; font-weight: 600; }
	.workouts { list-style: none; margin: 0.75rem 0 0; padding: 0; font-size: 0.84rem; }
	.workouts li { display: flex; justify-content: space-between; gap: 0.6rem; padding: 0.35rem 0; border-top: 1px dashed var(--grid); }
</style>
