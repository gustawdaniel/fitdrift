<script lang="ts">
	import { onMount } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { followFitJob, runFitJob, type FitJob } from '../../../lib/fitJob';
	import { num } from '../../../lib/components/charts/format';
	import DayRace from '../../../lib/components/charts/fit/DayRace.svelte';
	import DayTape from '../../../lib/components/charts/fit/DayTape.svelte';
	import EnergyBalance from '../../../lib/components/charts/fit/EnergyBalance.svelte';
	import Pace from '../../../lib/components/charts/fit/Pace.svelte';
	import Ridges from '../../../lib/components/charts/fit/Ridges.svelte';
	import SleepBars from '../../../lib/components/charts/fit/SleepBars.svelte';
	import StepYears from '../../../lib/components/charts/fit/StepYears.svelte';
	import WeekClock from '../../../lib/components/charts/fit/WeekClock.svelte';
	import WeighIns from '../../../lib/components/charts/fit/WeighIns.svelte';
	import Workouts from '../../../lib/components/charts/fit/Workouts.svelte';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import History from '@lucide/svelte/icons/history';

	let { data } = $props();
	const s = $derived(data.story);
	const label = (n: number) => (n === 0 ? 'Całość' : n === 365 ? 'Rok' : `${n} dni`);
	const period = $derived(data.days === 0 ? 'cała historia' : `ostatnie ${data.days} dni`);
	const typical = $derived(s.race.bands[24][2]);
	const peak = $derived.by(() => {
		const sum = Array.from({ length: 24 }, (_, h) => s.week.reduce((a, w) => a + w.hours[h] * w.days, 0));
		return sum.indexOf(Math.max(...sum));
	});
	const hour = $derived(Number(new Date().toLocaleString('en-GB', { timeZone: 'Europe/Warsaw', hour: '2-digit', hourCycle: 'h23' })));
	let busy = $state(false);
	let message = $state('');
	const FAILED = 'Nie udało się pobrać historii';
	const progress = (share: number) => (message = `Pobieram dane w tle${share ? ` (${Math.floor(share * 100)}%)` : ''}. Może to potrwać kilkanaście minut, możesz w tym czasie zamknąć stronę.`);
	async function track(run: () => Promise<FitJob>) {
		busy = true;
		progress(0);
		try {
			const { history: h } = await run();
			message = h ? `Pobrano ${num(h.days)} dni, ${num(h.sessions)} sesji i ${num(h.points)} pomiarów.${h.failed ? ` Nie udało się pobrać części okresów (${h.failed}), spróbuj ponownie.` : ''}` : 'Pobrano najnowsze dane.';
			await invalidateAll();
		} catch (e) {
			message = e instanceof Error ? e.message : FAILED;
		} finally {
			busy = false;
		}
	}
	const history = () => track(() => runFitJob({ history: true }, FAILED, progress));
	onMount(() => {
		const job = data.job;
		if (job?.state === 'running') void track(() => followFitJob(job.id, FAILED, progress));
	});
</script>

<svelte:head><title>FitDrift — Ruch i sen</title></svelte:head>

<main>
	<header class="page-head">
		<h1><a class="back" href="/charts" aria-label="Wróć do wykresów"><ChevronLeft size={20} /></a>Ruch i sen</h1>
		<nav class="ranges" aria-label="Zakres">{#each data.ranges as n (n)}<a href="?n={n}" class:active={data.days === n} data-sveltekit-noscroll data-sveltekit-replacestate>{label(n)}</a>{/each}</nav>
	</header>

	{#if !s.years.length}
		<section class="card"><p class="muted">{#if data.connected}Nie ma jeszcze danych o ruchu. Pobierz historię poniżej.{:else}Połącz Google Fit w <a href="/settings">Ustawieniach</a>, żeby zobaczyć swój ruch i sen.{/if}</p></section>
	{:else}
		<section class="tiles">
			<div><strong>{num(typical)}</strong><span>kroków w typowy dzień</span></div>
			<div><strong>{peak}:00</strong><span>najwięcej chodzisz</span></div>
			<div><strong>{num(s.hoursOf.walk)} h</strong><span>chodzenia, {s.tapeDays} dni</span></div>
			<div><strong>{num(s.hoursOf.vehicle)} h</strong><span>w pojazdach, {s.tapeDays} dni</span></div>
		</section>

		<section class="card"><h2>Taśma doby</h2><p class="sub">Ostatnie {s.tapeDays} dni, najnowszy na górze</p><DayTape days={s.tape} /></section>
		{#if s.race.days}
			<section class="card"><h2>Wyścig dnia</h2><p class="sub">Kroki narastająco, {period}</p><DayRace race={s.race} now={hour} /></section>
			<section class="card"><h2>Zegar tygodnia</h2><p class="sub">Kiedy chodzisz, {period}</p><WeekClock week={s.week} /></section>
		{/if}
		{#if s.ridges.length > 1}<section class="card"><h2>Góry kroków</h2><p class="sub">Jak zmienia się Twoja doba, {period}</p><Ridges ridges={s.ridges} /></section>{/if}
		{#if s.energy.length > 2}<section class="card"><h2>Bilans energii</h2><p class="sub">Zjedzone i spalone, {period}</p><EnergyBalance points={s.energy} /></section>{/if}
		{#if s.weighIns.length > 2}<section class="card"><h2>Waga o różnych porach</h2><p class="sub">Wszystkie pomiary z Google Fit, {period}</p><WeighIns points={s.weighIns} /></section>{/if}
		{#if s.sleep.nights.length > 2}<section class="card"><h2>Sen</h2><p class="sub">{#if s.sleep.recent}{data.days === 0 || s.sleep.nights.length === 365 ? `Ostatnie ${s.sleep.nights.length} zapisanych nocy` : period}{:else}W wybranym okresie brak zapisów, więc to ostatnie {s.sleep.nights.length} zapisanych nocy{/if}</p><SleepBars nights={s.sleep.nights} /></section>{/if}
		{#if s.pace.some((n) => n > 0)}<section class="card"><h2>Tempo chodzenia</h2><p class="sub">Ostatnie {s.tapeDays} dni</p><Pace bins={s.pace} /></section>{/if}
		{#if s.workouts.length}<section class="card"><h2>Treningi</h2><p class="sub">Cała historia, miesiąc po miesiącu</p><Workouts rows={s.workouts} /></section>{/if}
		<section class="card"><h2>Każdy dzień</h2><p class="sub">Kroki w całej historii</p><StepYears days={s.years} /></section>
	{/if}

	{#if data.connected}
		<section class="card more">
			<button onclick={history} disabled={busy}><History size={16} />{busy ? 'Pobieram…' : 'Pobierz całą historię z Google Fit'}</button>
			{#if message}<p class="muted" role="status">{message}</p>{/if}
		</section>
	{/if}
</main>

<style>
	.page-head { flex-wrap: wrap; }
	h1 { white-space: nowrap; }
	h2 { margin: 0; font-size: 1.05rem; }
	.sub { margin: 0.15rem 0 0.8rem; color: var(--text-3); font-size: 0.8rem; }
	.back { display: grid; color: var(--text-2); }
	.ranges { display: inline-flex; background: var(--surface); border: 1px solid var(--border); border-radius: 999px; padding: 0.2rem; }
	.ranges a { padding: 0.35rem 0.65rem; border-radius: 999px; color: var(--text-3); text-decoration: none; font-size: 0.8rem; white-space: nowrap; }
	.ranges a.active { background: var(--surface-2); color: var(--text-1); font-weight: 600; }
	.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(135px, 1fr)); gap: 0.6rem; margin: 0.9rem 0; }
	.tiles div { background: var(--surface); border: 1px solid var(--border); border-radius: 16px; padding: 0.8rem 0.9rem; }
	.tiles strong { display: block; font-size: 1.5rem; }
	.tiles span { color: var(--text-3); font-size: 0.78rem; }
	.more button { display: inline-flex; align-items: center; gap: 0.45rem; }
	.more p { margin: 0.6rem 0 0; }
</style>
