<script lang="ts">
	import { goto } from '$app/navigation';
	import Camera from '@lucide/svelte/icons/camera';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Settings from '@lucide/svelte/icons/settings-2';
	import type { FoodLog } from '../types';
	import { shrinkPhoto } from './capture';
	import EnergySphere from './EnergySphere.svelte';
	import EntryRow from './EntryRow.svelte';
	import LogSheet from './LogSheet.svelte';
	import MealSheet from './MealSheet.svelte';
	import { clock, useUi } from './msgs';
	import PendingList from './PendingList.svelte';
	import { queue } from './queue.svelte';

	interface Data {
		today: string;
		day: string;
		entries: FoodLog[];
		settings: { budget_kcal: number; protein_min_g: number | null; carbs_max_g: number | null; fat_max_g: number | null };
	}
	let { data }: { data: Data } = $props();
	const ui = useUi();
	let logging = $state(false);
	let openId = $state<number | null>(null);
	let camera: HTMLInputElement;
	const opened = $derived(data.entries.find((e) => e.id === openId) ?? null);
	const latest = $derived(data.entries.at(-1) ?? null);
	const sum = (k: 'calories' | 'protein' | 'carbs' | 'fat') => data.entries.reduce((s, e) => s + (e[k] ?? 0), 0);
	const kcal = $derived(sum('calories'));
	const target = $derived(data.settings.budget_kcal);
	// bez własnego celu kula porównuje z typowym podziałem energii; w liczbach celu wtedy nie pokazujemy
	const macros = $derived([
		{ key: 'protein', value: sum('protein'), target: data.settings.protein_min_g, usual: (target * 0.25) / 4 },
		{ key: 'carbs', value: sum('carbs'), target: data.settings.carbs_max_g, usual: (target * 0.45) / 4 },
		{ key: 'fat', value: sum('fat'), target: data.settings.fat_max_g, usual: (target * 0.3) / 9 }
	] as const);
	const fill = (v: number, t: number) => Math.min(1.15, t > 0 ? v / t : 0);
	const energy = $derived({
		kcal: fill(kcal, target),
		protein: fill(macros[0].value, macros[0].target ?? macros[0].usual),
		carbs: fill(macros[1].value, macros[1].target ?? macros[1].usual),
		fat: fill(macros[2].value, macros[2].target ?? macros[2].usual)
	});
	const left = $derived(Math.round(target - kcal));
	const spoken = $derived(`${ui().t.sphere}: ${ui().num(kcal)} ${ui().t.of} ${ui().num(target)} kcal, ${macros.map((m) => `${ui().t[m.key]} ${ui().num(m.value)} g`).join(', ')}`);

	function move(n: number) {
		const [y, m, d] = data.day.split('-').map(Number);
		const to = new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
		void goto(to >= data.today ? '/' : `/?d=${to}`, { reset: false });
	}
	async function onPhoto(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		const isToday = data.day === data.today;
		const time = isToday ? clock() : null;
		const date = data.day;
		logging = false;
		const kept = await queue.add({ text: '', image: await shrinkPhoto(file), date, time });
		if (!kept) queue.say({ text: ui().t.storageFull, bad: true });
	}
</script>

<main>
	<h1 class="rh-sr">FitDrift, {ui().day(data.day, data.today)}</h1>
	<div class="sphere"><EnergySphere {energy} absorbed={queue.absorbed} label={spoken} /></div>
	<a class="rh-btn bare square settings" href="/settings" aria-label={ui().t.settings}><Settings size={21} strokeWidth={1.6} /></a>

	<section class="rh-pane panel">
		<div class="days">
			<button class="rh-btn bare square" onclick={() => move(-1)} aria-label={ui().t.prevDay}><ChevronLeft size={20} /></button>
			<button class="rh-btn bare" onclick={() => goto('/', { reset: false })} disabled={data.day === data.today}>{ui().day(data.day, data.today)}</button>
			<button class="rh-btn bare square" onclick={() => move(1)} disabled={data.day === data.today} aria-label={ui().t.nextDay}><ChevronRight size={20} /></button>
		</div>
		<div class="energy rh-num">
			<p class="kcal"><strong>{ui().num(kcal)}</strong> / {ui().num(target)} kcal</p>
			<p class="left">{ui().num(Math.abs(left))} {left >= 0 ? ui().t.left : ui().t.over}</p>
		</div>
		<ul class="macros rh-num">
			{#each macros as m (m.key)}
				<li style:--c="var(--{m.key})">
					<span class="what">{ui().t[m.key]}</span>
					<span class="val">{ui().num(m.value)}{m.target == null ? '' : ` / ${ui().num(m.target)}`} g</span>
					{#if m.target != null}<span class="bar"><i style:width="{Math.min(100, (m.value / m.target) * 100)}%"></i></span>{/if}
				</li>
			{/each}
		</ul>
		<div class="rh-row log">
			<button class="rh-btn main big" onclick={() => (logging = true)}>{ui().t.logFood}</button>
			<button class="rh-btn cam" onclick={() => camera.click()} aria-label={ui().t.camera} title={ui().t.camera}><Camera size={24} strokeWidth={1.6} /></button>
		</div>
		<PendingList />
		{#if latest}<div class="latest"><EntryRow entry={latest} onOpen={(e) => (openId = e.id)} /></div>
		{:else if !queue.open.length && !queue.outgoing.length}<p class="rh-text none">{ui().t.nothingYet}</p>{/if}
	</section>
	<input bind:this={camera} type="file" accept="image/*" capture="environment" hidden onchange={onPhoto} />
</main>

{#if logging}<LogSheet day={data.day} today={data.today} onClose={() => (logging = false)} onCamera={() => camera.click()} />{/if}
{#if opened}<MealSheet entry={opened} today={data.today} onClose={() => (openId = null)} />{/if}

<style>
	main { position: relative; display: flex; flex-direction: column; min-height: calc(100dvh - 1rem - var(--tabbar-h) - 2rem - env(safe-area-inset-bottom)); margin: -1rem 0 -1.2rem; }
	.sphere { flex: 1 1 0; min-height: 210px; margin: 0 -1rem -1.2rem; }
	.settings { position: absolute; top: calc(env(safe-area-inset-top) + 0.5rem); right: -0.4rem; z-index: 2; }
	.panel { position: relative; z-index: 1; padding: 0.3rem 1rem 0.5rem; }
	.days { display: flex; align-items: center; justify-content: space-between; margin: 0 -0.7rem; }
	.days .rh-btn:disabled:not(.square) { opacity: 1; }
	.energy { display: flex; align-items: baseline; justify-content: space-between; gap: 1rem; }
	.energy p { margin: 0; color: var(--text-2); font-size: 0.95rem; }
	.kcal strong { color: var(--text-1); font-size: 2.3rem; font-weight: 300; letter-spacing: -0.01em; line-height: 1; }
	.macros { list-style: none; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 1rem; margin: 0.8rem 0 0.9rem; padding: 0; }
	.macros li { display: flex; flex-direction: column; gap: 0.15rem; }
	.what { color: var(--c); font-size: 0.78rem; letter-spacing: 0.03em; }
	.val { font-size: 0.9rem; white-space: nowrap; }
	.bar { height: 2px; margin-top: 0.25rem; background: var(--track); }
	.bar i { display: block; height: 100%; background: var(--c); box-shadow: 0 0 8px var(--c); transition: width 0.6s; }
	.big { flex: 1; min-height: 56px; font-size: 1.15rem; letter-spacing: 0.05em; }
	.cam { width: 64px; min-height: 56px; padding: 0; flex: none; }
	.latest { margin-top: 0.3rem; }
	.none { padding: 0.9rem 0 0.5rem; }
	@media (prefers-reduced-motion: reduce) { .bar i { transition: none; } }
</style>
