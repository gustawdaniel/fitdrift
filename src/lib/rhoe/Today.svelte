<script lang="ts">
	import Camera from '@lucide/svelte/icons/camera';
	import Scale from '@lucide/svelte/icons/scale';
	import ScanBarcode from '@lucide/svelte/icons/scan-barcode';
	import Logo from '../components/LogoIcon.svelte';
	import type { FoodLog } from '../types';
	import { energyError } from '../uncertainty';
	import { shrinkPhoto } from './capture';
	import EnergyDial from './EnergyDial.svelte';
	import LogSheet from './LogSheet.svelte';
	import { clock, useUi } from './msgs';
	import VoiceButton from './VoiceButton.svelte';
	import WeightSheet from './WeightSheet.svelte';
	import type { Media } from './capture';
	import PendingList from './PendingList.svelte';
	import { queue } from './queue.svelte';

	interface Data {
		today: string;
		entries: FoodLog[];
		dayWeight: number | null;
		lastWeight: { date: string; weight: number | null } | null;
		settings: { budget_kcal: number; protein_min_g: number | null; carbs_max_g: number | null; fat_max_g: number | null };
	}
	let { data }: { data: Data } = $props();
	const ui = useUi();
	let logging = $state<'list' | 'scan' | null>(null);
	let weighing = $state(false);
	let text = $state('');
	let recording = $state(false);
	const typed = $derived(text.trim());
	let camera: HTMLInputElement;
	const sum = (k: 'calories' | 'protein' | 'carbs' | 'fat') => data.entries.reduce((s, e) => s + (e[k] ?? 0), 0);
	const kcal = $derived(sum('calories'));
	const target = $derived(data.settings.budget_kcal);
	const macros = $derived([
		{ key: 'protein', value: sum('protein'), target: data.settings.protein_min_g },
		{ key: 'carbs', value: sum('carbs'), target: data.settings.carbs_max_g },
		{ key: 'fat', value: sum('fat'), target: data.settings.fat_max_g }
	] as const);

	async function send(image: Media | null) {
		const note = typed;
		const date = data.today;
		const kept = await queue.add({ text: note, image, date, time: clock() });
		text = '';
		if (!kept) queue.say({ text: ui().t.storageFull, bad: true });
	}
	async function onPhoto(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		logging = null;
		await send(await shrinkPhoto(file));
	}
</script>

<main>
	<header class="rh-pane strip rh-bar brand">
		<h1><Logo size={22} strokeWidth={2} />FitDrift<span class="rh-sr">, {ui().t.today}</span></h1>
	</header>
	<div class="dial"><EnergyDial {kcal} {target} protein={macros[0].value} carbs={macros[1].value} fat={macros[2].value} error={energyError(data.entries)} absorbed={queue.absorbed} /></div>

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
				<button type="button" class="rh-btn square" onclick={() => (weighing = true)} aria-label={ui().t.addWeight} title={ui().t.addWeight}><Scale size={24} strokeWidth={1.6} /></button>
				<VoiceButton size={24} bind:recording onVoice={send} onProblem={(t) => queue.say({ text: t, bad: true })} />
				{#if typed.length > 2}<button class="rh-btn main big">{ui().t.send}</button>
				{:else}<button type="button" class="rh-btn big" onclick={() => (logging = 'list')}>{ui().t.more}</button>{/if}
				<button type="button" class="rh-btn square" onclick={() => (logging = 'scan')} aria-label={ui().t.barcode} title={ui().t.barcode}><ScanBarcode size={24} strokeWidth={1.6} /></button>
				<button type="button" class="rh-btn square" onclick={() => camera.click()} aria-label={ui().t.camera} title={ui().t.camera}><Camera size={24} strokeWidth={1.6} /></button>
			</div>
		</form>
		<PendingList />
		{#if !data.entries.length && !queue.open.length && !queue.outgoing.length}<p class="rh-text none">{ui().t.nothingYet}</p>{/if}
	</section>
	<input bind:this={camera} type="file" accept="image/*" capture="environment" hidden onchange={onPhoto} />
</main>

{#if logging}<LogSheet day={data.today} today={data.today} scan={logging === 'scan'} onClose={() => (logging = null)} onCamera={() => camera.click()} />{/if}
{#if weighing}<WeightSheet today={data.today} current={data.dayWeight} last={data.lastWeight} onClose={() => (weighing = false)} />{/if}

<style>
	.brand { justify-content: center; }
	h1 { display: flex; align-items: center; justify-content: center; gap: 0.55rem; min-height: 48px; margin: 0; letter-spacing: 0.02em; }
	h1 :global(svg) { color: var(--kcal); filter: drop-shadow(0 0 7px var(--kcal)); }
	main { position: relative; display: flex; flex-direction: column; min-height: calc(100dvh - var(--tabbar-h) - 1.7rem - env(safe-area-inset-bottom)); margin: -1rem 0 -1.2rem; }
	.dial { flex: 1 1 0; min-height: 270px; margin: 1.4rem 0; }
	.panel { position: relative; z-index: 1; padding: 1.25rem 1.15rem; }
	.macros { list-style: none; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 1rem; margin: 0 0 1.6rem; padding: 0; }
	.macros li { display: flex; flex-direction: column; gap: 0.3rem; }
	.what { color: var(--c); font-size: 0.78rem; font-weight: 500; letter-spacing: 0.1em; text-transform: uppercase; }
	.val { font-size: 0.9rem; font-weight: 500; white-space: nowrap; }
	/* segmenty jak na cyfrowym wskaźniku paliwa */
	.bar { height: 11px; transform: skewX(-24deg); margin-top: 0.4rem; background: var(--track); mask: repeating-linear-gradient(90deg, #000 0 calc(10% - 2px), transparent calc(10% - 2px) 10%); }
	.bar i { display: block; height: 100%; background: var(--c); box-shadow: 0 0 12px var(--c); transition: width 0.6s; }
	form { margin: 0; }
	textarea { resize: none; border: 0; border-left: 4px solid #ff1a2e; background: #000; box-shadow: inset 26px 0 30px -18px #ff142866; }
	.listening { flex: 1; color: var(--bad-text); }
	/* pole i lista jedno pod drugim, obok kwadrat z czterech ikonek; mikrofon dokładnie nad aparatem */
	.ways { display: grid; grid-template-columns: minmax(0, 1fr) 60px 60px; grid-auto-rows: 60px; gap: 0.75rem; align-items: stretch; }
	.ways > :global(.rh-btn) { width: 100%; height: 100%; background: #1d1d21; font-weight: 500; letter-spacing: 0.04em; clip-path: polygon(0 0, 100% 0, 100% calc(100% - 8px), calc(100% - 8px) 100%, 0 100%); }
	.ways > :global(.rh-btn.square) { background: #d10f24; }
	/* neon: sama linia ze ściętym rogiem, w środku przezroczysto; poświata jest na przycisku, bo clip-path by ją uciął */
	.ways > .big:not(.main) { --l: 2.5px; position: relative; background: none; color: #ff8f99; clip-path: none; filter: drop-shadow(0 0 3px #ff2a3cb3) drop-shadow(0 0 11px #ff2a3c80); }
	.ways > .big:not(.main)::before {
		content: ''; position: absolute; inset: 0; background: #ff4454; pointer-events: none;
		clip-path: polygon(evenodd, 0 0, 100% 0, 100% calc(100% - 8px), calc(100% - 8px) 100%, 0 100%, 0 0,
			var(--l) var(--l), calc(100% - var(--l)) var(--l), calc(100% - var(--l)) calc(100% - 8px - 0.41 * var(--l)), calc(100% - 8px - 0.41 * var(--l)) calc(100% - var(--l)), var(--l) calc(100% - var(--l)), var(--l) var(--l));
	}
	.ways > .big:not(.main):active { color: #ffc2c8; }
	.ways > :global(.rh-btn.rec) { background: #f0f0f0; color: #d10f24; }
	.ways > :global(.rh-btn.main) { background: #f0f0f0; color: #0a0a0c; }
	.ways textarea { height: 100%; padding: 0.45rem 1rem; }
	.ways textarea::placeholder { color: var(--text-2); font-size: 1.15rem; line-height: 2.8rem; }
	.ways .listening { align-self: center; }
	.big { padding: 0 0.6rem; font-size: 1rem; line-height: 1.2; }
	@media (max-width: 400px) { .ways textarea { padding: 0.45rem 0.4rem 0.45rem 0.75rem; } .ways textarea::placeholder { font-size: 1.05rem; } .big { padding: 0 0.3rem; font-size: 0.92rem; letter-spacing: 0.01em !important; } }
	.none { padding: 0.9rem 0 0.5rem; }
	/* niższe telefony: cały panel ma się zmieścić nad zakładkami */
	@media (max-height: 760px) {
		.dial { min-height: 242px; margin: 1.1rem 0; }
		.panel { padding: 1.1rem; }
		.macros { margin-bottom: 1.25rem; }
		.ways { grid-template-columns: minmax(0, 1fr) 56px 56px; grid-auto-rows: 56px; gap: 0.65rem; }
		.ways textarea::placeholder { line-height: 2.5rem; }
	}
	@media (prefers-reduced-motion: reduce) { .bar i { transition: none; } }
</style>
