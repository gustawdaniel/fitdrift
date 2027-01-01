<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Plus from '@lucide/svelte/icons/plus';
	import { minutes, type UsualCourse } from '../dayCourse';
	import { NUTRIENTS, NUTRIENT_KEYS } from '../nutrients';
	import type { FoodLog } from '../types';
	import { energyError } from '../uncertainty';
	import { met, mondayOf, shiftDate, type Metric } from '../week';
	import AddMeal from './AddMeal.svelte';
	import { call } from './api';
	import DayChart from './DayChart.svelte';
	import EnergyDial from './EnergyDial.svelte';
	import EntryRow from './EntryRow.svelte';
	import MealSheet from './MealSheet.svelte';
	import { nutrientName, useUi } from './msgs';
	import PendingList from './PendingList.svelte';
	import { queue } from './queue.svelte';
	import Tiles, { type Tile } from './Tiles.svelte';

	interface Data {
		today: string;
		date: string;
		entries: FoodLog[];
		weight: number | null;
		usual: UsualCourse | null;
		settings: { budget_kcal: number; protein_min_g: number | null; carbs_max_g: number | null; fat_max_g: number | null };
	}
	let { data }: { data: Data } = $props();
	const ui = useUi();
	let openId = $state<number | null>(null);
	let adding = $state(false);
	const es = $derived(data.entries);
	const opened = $derived(es.find((e) => e.id === openId) ?? null);
	const running = $derived(data.date === data.today);
	const sum = (k: 'calories' | 'protein' | 'carbs' | 'fat') => es.reduce((s, e) => s + (e[k] ?? 0), 0);
	const day = $derived({ kcal: sum('calories'), protein: sum('protein'), carbs: sum('carbs'), fat: sum('fat') });
	const targets = $derived({ kcal: data.settings.budget_kcal, protein: data.settings.protein_min_g, carbs: data.settings.carbs_max_g, fat: data.settings.fat_max_g });
	const error = $derived(energyError(es));
	const tiles = $derived.by((): Tile[] => {
		const unit = (k: Metric) => (k === 'kcal' ? 'kcal' : 'g');
		const keys = ['kcal', 'protein', 'carbs', 'fat'] as const;
		const out: Tile[] = keys.map((key) => ({ key, value: ui().num(day[key]), sub: targets[key] ? `${ui().t.of} ${ui().num(targets[key])} ${unit(key)}` : unit(key) }));
		// dzień, który trwa, nie ma jeszcze wyniku
		const set = keys.filter((k) => targets[k] != null);
		if (!running && set.length) out.push({ key: 'all', value: String(set.filter((k) => met(day, k, targets)).length), of: String(set.length), sub: ui().t.goals });
		return out;
	});

	const facts = $derived.by(() => {
		const t = ui().t;
		const out: { what: string; value: string; note?: string }[] = [];
		const top = (k: 'calories' | 'protein') => es.reduce((a, b) => ((b[k] ?? 0) > (a[k] ?? 0) ? b : a));
		if (es.length > 1 && day.kcal > 0) {
			const big = top('calories');
			out.push({ what: t.biggest, value: big.name, note: `${Math.round(((big.calories ?? 0) / day.kcal) * 100)}% ${t.ofEnergy}` });
			if (day.protein > 0) {
				const p = top('protein');
				out.push({ what: t.mostProtein, value: p.name, note: `${ui().num(p.protein)} g` });
			}
			const at = es.map((e) => minutes(e.eaten_time)).filter((m) => m != null);
			const span = Math.max(...at) - Math.min(...at);
			if (at.length > 1 && span > 0) {
				const times = es.map((e) => e.eaten_time).filter((v) => v != null).sort();
				out.push({ what: t.firstLast, value: `${times[0]}–${times.at(-1)}`, note: `${Math.floor(span / 60)} h ${span % 60} min` });
			}
		}
		// różnica mniejsza niż błąd szacunków to żadna różnica
		if (!running && data.usual && es.length) {
			const d = day.kcal - data.usual.total;
			out.push({ what: t.againstUsual, value: Math.abs(d) <= error ? t.similar : `${ui().num(Math.abs(d))} kcal ${d > 0 ? t.moreThan : t.lessThan}`, note: Math.abs(d) <= error ? t.withinError : undefined });
		}
		return out;
	});

	const micro = $derived(
		NUTRIENTS.map((n) => {
			const has = es.filter((e) => e[n.key] != null);
			return { ...n, value: has.length ? has.reduce((s, e) => s + e[n.key]!, 0) : null, missing: es.length - has.length };
		}).filter((n) => n.value != null)
	);
	const withMicro = $derived(es.filter((e) => NUTRIENT_KEYS.some((k) => e[k] != null)).length);
	async function saveWeight(e: SubmitEvent) {
		e.preventDefault();
		const v = Number(new FormData(e.currentTarget as HTMLFormElement).get('w'));
		if (!(v > 0)) return;
		try {
			await call('/api/weights', 'POST', { date: data.date, weight: v });
			await invalidateAll();
		} catch {
			queue.say({ text: ui().t.retryLater, bad: true });
		}
	}
</script>

<main>
	<header class="rh-pane strip rh-bar">
		<a class="rh-btn bare square" href="/diary/{shiftDate(data.date, -1)}" aria-label={ui().t.prevDay}><ChevronLeft size={20} /></a>
		<h1>{ui().day(data.date, data.today)}</h1>
		{#if !running}<a class="rh-btn bare square" href="/diary/{shiftDate(data.date, 1)}" aria-label={ui().t.nextDay}><ChevronRight size={20} /></a>{:else}<button class="rh-btn bare square" disabled aria-label={ui().t.nextDay}><ChevronRight size={20} /></button>{/if}
	</header>
	{#if es.length}
		<div class="dial"><EnergyDial kcal={day.kcal} protein={day.protein} carbs={day.carbs} fat={day.fat} target={data.settings.budget_kcal} {error} absorbed={queue.absorbed} small /></div>
	{/if}
	<a class="back" class:alone={!es.length} href="/diary?w={mondayOf(data.date)}"><ArrowLeft size={18} />{ui().t.backToDiary}</a>
	<div class="rh-pane panel">
		{#if es.length}
			<Tiles {tiles} label={ui().day(data.date, data.today)} />
			{#if es.some((e) => minutes(e.eaten_time) != null && (e.calories ?? 0) > 0)}{#key data.date}<DayChart entries={es} usual={data.usual} target={data.settings.budget_kcal} now={running} />{/key}{/if}
			{#if facts.length}
				<dl class="facts">{#each facts as f (f.what)}<div><dt>{f.what}</dt><dd>{f.value}{#if f.note}<small class="rh-num">{f.note}</small>{/if}</dd></div>{/each}</dl>
			{/if}
		{/if}

		<div class="rh-row head">
			<h2 class="rh-label">{ui().t.meals}</h2>
			<button class="rh-btn bare square" onclick={() => (adding = true)} aria-label={ui().t.logFood}><Plus size={20} /></button>
		</div>
		<PendingList />
		{#if es.length}<ul class="rh-list">{#each es as e (e.id)}<li><EntryRow entry={e} onOpen={(x) => (openId = x.id)} /></li>{/each}</ul>
		{:else}<p class="rh-text none">{ui().t.noEntries}</p>{/if}

		{#if micro.length}
			<details>
				<summary>{ui().t.nutrients}</summary>
				<dl class="micro rh-num">{#each micro as n (n.key)}<div><dt>{nutrientName(ui().lang, n.key, n.label)}</dt><dd>{n.missing ? '≥ ' : ''}{ui().num(n.value, 1)} {n.unit}</dd></div>{/each}</dl>
				<p class="rh-text small">{withMicro} {ui().t.of} {es.length} {ui().t.withData}</p>
			</details>
		{/if}
		{#key data.date}
			<form class="rh-row" onsubmit={saveWeight}>
				<input class="rh-field rh-num" name="w" type="number" inputmode="decimal" min="20" max="400" step="0.1" placeholder={ui().t.weight} value={data.weight} aria-label="{ui().t.weight}, kg" />
				<button class="rh-btn">{ui().t.saveWeight}</button>
			</form>
		{/key}
	</div>
</main>

{#if adding}<AddMeal day={data.date} today={data.today} onClose={() => (adding = false)} />{/if}
{#if opened}<MealSheet entry={opened} today={data.today} onClose={() => (openId = null)} />{/if}

<style>
	main { position: relative; margin: -1rem 0 0; }
	h1 { margin: 0; text-align: center; }
	h1::first-letter { text-transform: uppercase; }
	.dial { height: 212px; margin: 1.1rem 0; }
	.panel { padding: 1.1rem 1rem 0.6rem; }
	.head { justify-content: space-between; margin-top: 1rem; border-bottom: 1px solid var(--pane-edge); }
	.head .rh-btn { margin-right: -0.7rem; }
	.none { padding: 0.8rem 0; }
	dl { margin: 0; }
	dd { margin: 0; }
	dt { color: var(--text-2); }
	.facts { margin-top: 1.2rem; }
	.facts div { display: grid; grid-template-columns: 7.2rem minmax(0, 1fr); gap: 0.8rem; align-items: baseline; padding: 0.55rem 0; border-top: 1px solid var(--grid); }
	.facts dt { font-size: 0.85rem; }
	.facts dd { font-family: var(--sentence); font-size: 1.1rem; line-height: 1.25; text-align: right; }
	.facts small { display: block; color: var(--text-3); font-family: var(--ui); font-size: 0.8rem; }
	summary { min-height: 48px; display: flex; align-items: center; cursor: pointer; color: var(--text-2); font-size: 0.92rem; border-top: 1px solid var(--grid); }
	.micro { display: grid; grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr)); gap: 0.35rem 1.5rem; font-size: 0.9rem; }
	.micro div { display: flex; justify-content: space-between; gap: 0.5rem; }
	.small { font-size: 0.95rem; color: var(--text-3); margin: 0.4rem 0; }
	form { margin: 0.8rem 0 0.4rem; }
	form input { width: 7rem; }
	/* powrót jako osobny pasek między tarczą a panelem */
	/* bez panelu: sam tekst i świecąca linia, która gaśnie w prawo */
	.back { position: relative; display: flex; align-items: center; gap: 0.7rem; width: min(17rem, 100%); min-height: 48px; margin-bottom: 1.1rem; color: var(--text-1); font-size: 1.1rem; letter-spacing: 0.04em; text-decoration: none; }
	.back::after { content: ''; position: absolute; inset: auto 0 0; height: 12px; pointer-events: none; background: linear-gradient(#ff4454, #ff4454) 0 5px / 100% 2px no-repeat, radial-gradient(100% 50% at 0 50%, #ff1a2e8c, transparent); mask: linear-gradient(90deg, #000 45%, transparent); }
	.back.alone { margin-top: 1.4rem; }
</style>
