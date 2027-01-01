<script lang="ts">
	import { NUTRIENTS, NUTRIENT_KEYS } from '../nutrients';
	import { invalidateAll } from '$app/navigation';
	import { parseMeta } from '../meal';
	import type { FoodLog } from '../types';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Plus from '@lucide/svelte/icons/plus';
	import { mondayOf, shiftDate, weekSummary } from '../week';
	import { call } from './api';
	import EntryRow from './EntryRow.svelte';
	import LogSheet from './LogSheet.svelte';
	import MealSheet from './MealSheet.svelte';
	import { clock, nutrientName, useUi } from './msgs';
	import PendingList from './PendingList.svelte';
	import { queue } from './queue.svelte';
	import { shrinkPhoto } from './capture';
	import EnergyDial from './EnergyDial.svelte';
	import WeekSummary from './WeekSummary.svelte';

	interface Data {
		today: string;
		monday: string;
		/** od najnowszego; dni, których jeszcze nie było, tu nie ma */
		days: { date: string; weight: number | null; entries: FoodLog[] }[];
		prev: string | null;
		next: string | null;
		settings: { budget_kcal: number; protein_min_g: number | null; carbs_max_g: number | null; fat_max_g: number | null };
		review: FoodLog[];
	}
	let { data }: { data: Data } = $props();
	const ui = useUi();
	let openId = $state<number | null>(null);
	let logDay = $state<string | null>(null);
	let camera: HTMLInputElement;
	const opened = $derived(data.days.flatMap((d) => d.entries).find((e) => e.id === openId) ?? data.review.find((e) => e.id === openId) ?? null);
	const total = (es: FoodLog[], k: 'calories' | 'protein' | 'carbs' | 'fat') => es.reduce((s, e) => s + (e[k] ?? 0), 0);
	const targets = $derived({ kcal: data.settings.budget_kcal, protein: data.settings.protein_min_g, carbs: data.settings.carbs_max_g, fat: data.settings.fat_max_g });
	const summary = $derived(
		weekSummary(
			data.days.map((d) => ({ date: d.date, entries: d.entries.length, kcal: total(d.entries, 'calories'), protein: total(d.entries, 'protein'), carbs: total(d.entries, 'carbs'), fat: total(d.entries, 'fat') })),
			targets,
			data.today
		)
	);
	const title = $derived.by(() => {
		const now = mondayOf(data.today);
		if (data.monday === now) return ui().t.thisWeek;
		if (data.monday === shiftDate(now, -7)) return ui().t.lastWeek;
		return ui().range(data.monday, shiftDate(data.monday, 6));
	});
	const micro = (es: FoodLog[]) =>
		NUTRIENTS.map((n) => {
			const has = es.filter((e) => e[n.key] != null);
			return { ...n, value: has.length ? has.reduce((s, e) => s + e[n.key]!, 0) : null, missing: es.length - has.length };
		}).filter((n) => n.value != null);
	const withMicro = (es: FoodLog[]) => es.filter((e) => NUTRIENT_KEYS.some((k) => e[k] != null)).length;
	async function saveWeight(date: string, e: SubmitEvent) {
		e.preventDefault();
		const v = Number(new FormData(e.currentTarget as HTMLFormElement).get('w'));
		if (!(v > 0)) return;
		try {
			await call('/api/weights', 'POST', { date, weight: v });
			await invalidateAll();
		} catch {
			queue.say({ text: ui().t.retryLater, bad: true });
		}
	}
	async function onPhoto(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		const date = logDay ?? data.today;
		if (!file) return;
		logDay = null;
		await queue.add({ text: '', image: await shrinkPhoto(file), date, time: date === data.today ? clock() : null });
	}
</script>

<main>
	<h1 class="rh-sr">{ui().t.diary}</h1>
	<header class="rh-pane strip rh-bar">
		{#if data.prev}<a class="rh-btn bare square" href="/diary?w={data.prev}" aria-label={ui().t.prevWeek}><ChevronLeft size={20} /></a>{:else}<button class="rh-btn bare square" disabled aria-label={ui().t.prevWeek}><ChevronLeft size={20} /></button>{/if}
		{#if data.next}<a class="rh-btn bare" href="/diary">{title}</a>{:else}<button class="rh-btn bare" disabled>{title}</button>{/if}
		{#if data.next}<a class="rh-btn bare square" href="/diary?w={data.next}" aria-label={ui().t.nextWeek}><ChevronRight size={20} /></a>{:else}<button class="rh-btn bare square" disabled aria-label={ui().t.nextWeek}><ChevronRight size={20} /></button>{/if}
	</header>
	{#if summary}
		{@const [kcal, protein, carbs, fat] = summary.metrics.map((m) => m.avg)}
		<div class="dial"><EnergyDial {kcal} {protein} {carbs} {fat} target={data.settings.budget_kcal} absorbed={0} small caption={summary.onlyToday ? ui().t.todaySoFar : ui().t.dailyAverage} /></div>
	{/if}
	<div class="rh-pane panel" class:alone={!summary}>
		{#if summary}<WeekSummary {summary} />{/if}
		{#if queue.open.length || queue.outgoing.length}<section class="block"><PendingList /></section>{/if}
		{#if data.review.length}
			<details class="block">
				<summary>{data.review.length} {ui().t.toReview}</summary>
				<ul class="rh-list">{#each data.review as e (e.id)}<li><EntryRow entry={e} onOpen={(x) => (openId = x.id)} /></li>{/each}</ul>
			</details>
		{/if}

		{#each data.days as d (d.date)}
			<section class="day" aria-label={ui().day(d.date, data.today)}>
				<div class="rh-row head">
					<h2>{ui().day(d.date, data.today)}</h2>
					{#if d.entries.length}<p class="rh-num">{ui().num(total(d.entries, 'calories'))} kcal</p>{/if}
					<button class="rh-btn bare square" onclick={() => (logDay = d.date)} aria-label="{ui().t.logFood}, {ui().day(d.date, data.today)}"><Plus size={20} /></button>
				</div>
				{#if d.entries.length}
					<ul class="rh-list line">{#each d.entries as e (e.id)}<li><EntryRow entry={e} onOpen={(x) => (openId = x.id)} /></li>{/each}</ul>
				{:else}<p class="rh-text none">{ui().t.noEntries}</p>{/if}
				<details>
					<summary>{ui().t.details}{#if d.weight != null}<span class="rh-num">{ui().num(d.weight, 1)} kg</span>{/if}</summary>
					{#if d.entries.length}
						<p class="sums rh-num">{#each ['protein', 'carbs', 'fat'] as const as m (m)}<span class="{m}-c">{ui().t[m]} {ui().num(total(d.entries, m))} g</span>{/each}</p>
						{#if withMicro(d.entries)}
							<dl class="rh-num">{#each micro(d.entries) as n (n.key)}<div><dt>{nutrientName(ui().lang, n.key, n.label)}</dt><dd>{n.missing ? '≥ ' : ''}{ui().num(n.value, 1)} {n.unit}</dd></div>{/each}</dl>
							<p class="rh-text small">{withMicro(d.entries)} {ui().t.of} {d.entries.length} {ui().t.withData}</p>
						{/if}
					{/if}
					<form class="rh-row" onsubmit={(e) => saveWeight(d.date, e)}>
						<input class="rh-field rh-num" name="w" type="number" inputmode="decimal" min="20" max="400" step="0.1" placeholder={ui().t.weight} value={d.weight} aria-label="{ui().t.weight}, kg" />
						<button class="rh-btn">{ui().t.saveWeight}</button>
					</form>
				</details>
			</section>
		{/each}
	</div>
	<input bind:this={camera} type="file" accept="image/*" capture="environment" hidden onchange={onPhoto} />
</main>

{#if logDay}<LogSheet day={logDay} today={data.today} onClose={() => (logDay = null)} onCamera={() => camera.click()} />{/if}
{#if opened}<MealSheet entry={opened} today={data.today} onClose={() => (openId = null)} />{/if}

<style>
	/* mała tarcza nad panelem, jak hologram w Kinesis */
	.dial { height: 212px; margin: 1.1rem 0; }
	.panel { padding: 1.1rem 1rem 0.4rem; }
	.panel.alone { margin-top: 1.4rem; }
	.block { margin-bottom: 1rem; padding: 0 0.8rem; background: var(--face); }
	.day + .day { margin-top: 1.2rem; }
	.head { border-bottom: 1px solid var(--pane-edge); }
	h2 { flex: 1; margin: 0; font-size: 1.05rem; font-weight: 300; letter-spacing: 0.02em; }
	h2::first-letter { text-transform: uppercase; }
	.head p { margin: 0; color: var(--text-2); font-size: 0.95rem; }
	.head .rh-btn { margin-right: -0.7rem; }
	.none { padding: 0.8rem 0; }
	summary { display: flex; align-items: center; justify-content: space-between; min-height: 44px; cursor: pointer; color: var(--text-3); font-size: 0.88rem; }
	.sums { display: flex; flex-wrap: wrap; gap: 0.2rem 1rem; margin: 0 0 0.6rem; font-size: 0.9rem; }
	dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr)); gap: 0.35rem 1.5rem; margin: 0; font-size: 0.9rem; }
	dl div { display: flex; justify-content: space-between; gap: 0.5rem; }
	dt { color: var(--text-2); }
	dd { margin: 0; }
	.small { font-size: 0.95rem; color: var(--text-3); margin: 0.4rem 0; }
	form { margin: 0.6rem 0 0; }
	form input { width: 7rem; }
	main { position: relative; margin: -1rem 0 0; }
</style>
