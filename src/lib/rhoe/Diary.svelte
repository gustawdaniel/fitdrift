<script lang="ts">
	import { goto } from '$app/navigation';
	import CalendarDays from '@lucide/svelte/icons/calendar-days';
	import type { FoodLog } from '../types';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Plus from '@lucide/svelte/icons/plus';
	import { mondayOf, shiftDate, weekSummary } from '../week';
	import EntryRow from './EntryRow.svelte';
	import AddMeal from './AddMeal.svelte';
	import MealSheet from './MealSheet.svelte';
	import { useUi } from './msgs';
	import PendingList from './PendingList.svelte';
	import { queue } from './queue.svelte';
	import EnergyDial from './EnergyDial.svelte';
	import WeekPicker from './WeekPicker.svelte';
	import WeekSummary from './WeekSummary.svelte';

	interface Data {
		today: string;
		monday: string;
		/** od najnowszego; dni, których jeszcze nie było, tu nie ma */
		days: { date: string; weight: number | null; entries: FoodLog[] }[];
		prev: string | null;
		next: string | null;
		/** dni z wpisami, od najstarszego */
		logged: string[];
		settings: { budget_kcal: number; protein_min_g: number | null; carbs_max_g: number | null; fat_max_g: number | null };
		review: FoodLog[];
	}
	let { data }: { data: Data } = $props();
	const ui = useUi();
	let openId = $state<number | null>(null);
	let logDay = $state<string | null>(null);
	let choosing = $state(false);
	let chosen: string | null = null;
	// kalendarz ma swój wpis w historii: najpierw go zamykamy, dopiero potem zmieniamy tydzień
	function pick(monday: string) {
		chosen = monday;
		history.back();
	}
	function onPicked() {
		choosing = false;
		const to = chosen;
		chosen = null;
		if (to && to !== data.monday) setTimeout(() => void goto(`/diary?w=${to}`), 0);
	}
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
</script>

<main>
	<h1 class="rh-sr">{ui().t.diary}</h1>
	<header class="rh-pane strip rh-bar">
		{#if data.prev}<a class="rh-btn bare square" href="/diary?w={data.prev}" aria-label={ui().t.prevWeek}><ChevronLeft size={20} /></a>{:else}<button class="rh-btn bare square" disabled aria-label={ui().t.prevWeek}><ChevronLeft size={20} /></button>{/if}
		<button class="rh-btn bare" onclick={() => (choosing = true)} aria-haspopup="dialog" title={ui().t.pickWeek}>{title}<CalendarDays size={20} strokeWidth={1.8} /></button>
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
					<h2><a href="/diary/{d.date}">{ui().day(d.date, data.today)}</a></h2>
					{#if d.entries.length}<p class="rh-num">{ui().num(total(d.entries, 'calories'))} kcal</p>{/if}
					<button class="rh-btn bare square" onclick={() => (logDay = d.date)} aria-label="{ui().t.logFood}, {ui().day(d.date, data.today)}"><Plus size={20} /></button>
				</div>
				{#if d.entries.length}
					<ul class="rh-list line">{#each d.entries as e (e.id)}<li><EntryRow entry={e} onOpen={(x) => (openId = x.id)} /></li>{/each}</ul>
				{:else}<p class="rh-text none">{ui().t.noEntries}</p>{/if}
				<a class="more" href="/diary/{d.date}">{ui().t.dayView}{#if d.weight != null}<span class="rh-num">{ui().num(d.weight, 1)} kg</span>{/if}<ChevronRight size={17} /></a>
			</section>
		{/each}
	</div>
</main>

{#if choosing}<WeekPicker monday={data.monday} today={data.today} logged={data.logged} onPick={pick} onClose={onPicked} />{/if}
{#if logDay}<AddMeal day={logDay} today={data.today} onClose={() => (logDay = null)} />{/if}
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
	.head p { margin: 0; color: var(--text-2); font-size: 0.95rem; }
	.head .rh-btn { margin-right: -0.7rem; }
	.none { padding: 0.8rem 0; }
	summary { display: flex; align-items: center; justify-content: space-between; min-height: 44px; cursor: pointer; color: var(--text-3); font-size: 0.88rem; }
	h2 a { display: block; line-height: 44px; color: inherit; text-decoration: none; }
	h2 a::first-letter { text-transform: uppercase; }
	.more { display: flex; align-items: center; gap: 0.6rem; min-height: 44px; color: var(--text-2); font-size: 0.9rem; text-decoration: none; }
	.more span { margin-left: auto; color: var(--text-3); }
	.more > :global(svg:only-of-type) { color: var(--text-3); }
	.more:not(:has(span)) { justify-content: space-between; }
	main { position: relative; margin: -1rem 0 0; }
</style>
