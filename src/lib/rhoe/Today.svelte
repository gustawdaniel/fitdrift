<script lang="ts">
	import { goto } from '$app/navigation';
	import Camera from '@lucide/svelte/icons/camera';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import type { FoodLog } from '../types';
	import { shrinkPhoto } from './capture';
	import EnergyDial from './EnergyDial.svelte';
	import EntryRow from './EntryRow.svelte';
	import LogSheet from './LogSheet.svelte';
	import MealSheet from './MealSheet.svelte';
	import { clock, useUi } from './msgs';
	import VoiceButton from './VoiceButton.svelte';
	import type { Media } from './capture';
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
	let text = $state('');
	let recording = $state(false);
	const typed = $derived(text.trim());
	let openId = $state<number | null>(null);
	let camera: HTMLInputElement;
	const opened = $derived(data.entries.find((e) => e.id === openId) ?? null);
	const latest = $derived(data.entries.at(-1) ?? null);
	const sum = (k: 'calories' | 'protein' | 'carbs' | 'fat') => data.entries.reduce((s, e) => s + (e[k] ?? 0), 0);
	const kcal = $derived(sum('calories'));
	const target = $derived(data.settings.budget_kcal);
	const macros = $derived([
		{ key: 'protein', value: sum('protein'), target: data.settings.protein_min_g },
		{ key: 'carbs', value: sum('carbs'), target: data.settings.carbs_max_g },
		{ key: 'fat', value: sum('fat'), target: data.settings.fat_max_g }
	] as const);

	function move(n: number) {
		const [y, m, d] = data.day.split('-').map(Number);
		const to = new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
		void goto(to >= data.today ? '/' : `/?d=${to}`, { reset: false });
	}
	async function send(image: Media | null) {
		const note = typed;
		const date = data.day;
		const kept = await queue.add({ text: note, image, date, time: date === data.today ? clock() : null });
		text = '';
		if (!kept) queue.say({ text: ui().t.storageFull, bad: true });
	}
	async function onPhoto(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		logging = false;
		await send(await shrinkPhoto(file));
	}
</script>

<main>
	<h1 class="rh-sr">FitDrift, {ui().day(data.day, data.today)}</h1>
	<header class="rh-pane strip days">
		<button class="rh-btn bare square" onclick={() => move(-1)} aria-label={ui().t.prevDay}><ChevronLeft size={20} /></button>
		<button class="rh-btn bare" onclick={() => goto('/', { reset: false })} disabled={data.day === data.today}>{ui().day(data.day, data.today)}</button>
		<button class="rh-btn bare square" onclick={() => move(1)} disabled={data.day === data.today} aria-label={ui().t.nextDay}><ChevronRight size={20} /></button>
	</header>
	<div class="dial"><EnergyDial {kcal} {target} protein={macros[0].value} carbs={macros[1].value} fat={macros[2].value} absorbed={queue.absorbed} /></div>

	<section class="rh-pane panel">
		<ul class="macros rh-num">
			{#each macros as m (m.key)}
				<li style:--c="var(--{m.key})">
					<span class="what">{ui().t[m.key]}</span>
					<span class="val">{ui().num(m.value)}{m.target == null ? '' : ` / ${ui().num(m.target)}`} g</span>
					{#if m.target != null}<span class="bar"><i style:width="{Math.min(100, (m.value / m.target) * 100)}%"></i></span>{/if}
				</li>
			{/each}
		</ul>
		<form onsubmit={(e) => (e.preventDefault(), typed.length > 2 && send(null))}>
			<label class="rh-sr" for="what">{ui().t.describe}</label>
			<div class="ways">
				{#if recording}<p class="rh-text listening" role="status">{ui().t.listening}…</p>
				{:else}<textarea id="what" class="rh-field" rows={2} bind:value={text} placeholder={ui().t.describe} maxlength="1000" enterkeyhint="send" onkeydown={(e) => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), typed.length > 2 && send(null))}></textarea>{/if}
				<VoiceButton size={24} bind:recording onVoice={send} onProblem={(t) => queue.say({ text: t, bad: true })} />
				{#if typed.length > 2}<button class="rh-btn main big">{ui().t.send}</button>
				{:else}<button type="button" class="rh-btn big" onclick={() => (logging = true)}>{ui().t.more}</button>{/if}
				<button type="button" class="rh-btn square" onclick={() => camera.click()} aria-label={ui().t.camera} title={ui().t.camera}><Camera size={24} strokeWidth={1.6} /></button>
			</div>
		</form>
		<PendingList />
		{#if latest}<div class="latest"><EntryRow entry={latest} onOpen={(e) => (openId = e.id)} /></div>
		{:else if !queue.open.length && !queue.outgoing.length}<p class="rh-text none">{ui().t.nothingYet}</p>{/if}
	</section>
	<input bind:this={camera} type="file" accept="image/*" capture="environment" hidden onchange={onPhoto} />
</main>

{#if logging}<LogSheet day={data.day} today={data.today} onClose={() => (logging = false)} onCamera={() => camera.click()} />{/if}
{#if opened}<MealSheet entry={opened} today={data.today} onClose={() => (openId = null)} />{/if}

<style>
	main { position: relative; display: flex; flex-direction: column; min-height: calc(100dvh - var(--tabbar-h) - 1.7rem - env(safe-area-inset-bottom)); margin: -1rem 0 -1.2rem; }
	.dial { flex: 1 1 0; min-height: 270px; margin: 1.4rem 0; }
	.panel { position: relative; z-index: 1; padding: 1.25rem 1.15rem 0.7rem; }
	.days { position: sticky; top: env(safe-area-inset-top); z-index: 3; display: flex; align-items: center; justify-content: space-between; margin: 0 -1rem; border-width: 0; }
	.days .rh-btn { min-height: 48px; }
	.days .rh-btn:not(.square) { flex: 1; color: var(--text-1); font-size: 1.1rem; }
	.days .rh-btn:disabled:not(.square) { opacity: 1; }
	.macros { list-style: none; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 1rem; margin: 0 0 1.6rem; padding: 0; }
	.macros li { display: flex; flex-direction: column; gap: 0.3rem; }
	.what { color: var(--c); font-size: 0.78rem; font-weight: 500; letter-spacing: 0.1em; text-transform: uppercase; }
	.val { font-size: 0.9rem; font-weight: 500; white-space: nowrap; }
	/* segmenty jak na cyfrowym wskaźniku paliwa */
	.bar { height: 11px; transform: skewX(-24deg); margin-top: 0.4rem; background: var(--track); mask: repeating-linear-gradient(90deg, #000 0 calc(10% - 2px), transparent calc(10% - 2px) 10%); }
	.bar i { display: block; height: 100%; background: var(--c); box-shadow: 0 0 12px var(--c); transition: width 0.6s; }
	form { margin: 0; }
	textarea { resize: none; border: 0; border-left: 4px solid #ff1a2e; background: #000; box-shadow: inset 0 0 0 1px #ffffff38, inset 26px 0 30px -18px #ff142866; }
	.listening { flex: 1; color: var(--bad-text); }
	/* mikrofon i aparat w jednej kolumnie, dokładnie pod sobą */
	.ways { display: grid; grid-template-columns: minmax(0, 1fr) 60px; grid-auto-rows: 60px; gap: 0.75rem; align-items: stretch; }
	.ways > :global(.rh-btn) { width: 100%; height: 100%; background: #1d1d21; font-weight: 500; letter-spacing: 0.04em; clip-path: polygon(0 0, 100% 0, 100% calc(100% - 12px), calc(100% - 12px) 100%, 0 100%); }
	.ways > :global(.rh-btn.square) { background: #d10f24; }
	.ways > :global(.rh-btn.rec) { background: #f0f0f0; color: #d10f24; }
	.ways > :global(.rh-btn.main) { background: #f0f0f0; color: #0a0a0c; }
	.ways textarea { height: 100%; padding: 0.45rem 1rem; }
	.ways textarea::placeholder { color: var(--text-2); font-size: 1.15rem; line-height: 2.8rem; }
	.ways .listening { align-self: center; }
	.big { font-size: 1.05rem; }
	.latest { margin-top: 0.9rem; }
	.none { padding: 0.9rem 0 0.5rem; }
	/* niższe telefony: ostatni posiłek ma się zmieścić nad zakładkami */
	@media (max-height: 760px) {
		.dial { min-height: 242px; margin: 1.1rem 0; }
		.panel { padding: 1.1rem 1.1rem 0.3rem; }
		.macros { margin-bottom: 1.25rem; }
		.ways { grid-template-columns: minmax(0, 1fr) 56px; grid-auto-rows: 56px; gap: 0.65rem; }
		.ways textarea::placeholder { line-height: 2.5rem; }
		.latest { margin-top: 0.45rem; }
	}
	@media (prefers-reduced-motion: reduce) { .bar i { transition: none; } }
</style>
