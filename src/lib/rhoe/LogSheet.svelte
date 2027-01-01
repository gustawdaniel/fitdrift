<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { onMount } from 'svelte';
	import Camera from '@lucide/svelte/icons/camera';
	import ImageIcon from '@lucide/svelte/icons/image';
	import Plus from '@lucide/svelte/icons/plus';
	import ScanBarcode from '@lucide/svelte/icons/scan-barcode';
	import BarcodeScanner from '../components/BarcodeScanner.svelte';
	import { itemFrom } from '../meal';
	import type { Portion } from '../types';
	import AmountPicker from './AmountPicker.svelte';
	import { ApiError, call, newKey } from './api';
	import { shrinkPhoto, type Media } from './capture';
	import { clock, useUi } from './msgs';
	import ProductSearch from './ProductSearch.svelte';
	import { toProduct, type Found, type SearchResult } from './products';
	import { queue } from './queue.svelte';
	import Sheet from './Sheet.svelte';
	import VoiceButton from './VoiceButton.svelte';

	interface Usual {
		id: number;
		name: string;
		calories: number | null;
		times: number;
	}
	let { day, today, onClose, onCamera, scan = false }: { day: string; today: string; onClose: () => void; onCamera: () => void; /** od razu skaner kodu; anulowanie zamyka wtedy całość */ scan?: boolean } = $props();
	const ui = useUi();
	let text = $state('');
	// svelte-ignore state_referenced_locally
	let date = $state(day);
	let time = $state('');
	let usual = $state.raw<{ recent: Usual[]; frequent: Usual[] } | null>(null);
	let tab = $state<'recent' | 'frequent'>('recent');
	let picked = $state.raw<Found | null>(null);
	let pickedFrom = $state<'search' | 'barcode'>('search');
	let grams = $state<number | null>(null);
	let portion = $state<Portion | null>(null);
	// svelte-ignore state_referenced_locally
	let scanning = $state(scan);
	let recording = $state(false);
	let busy = $state(false);
	let error = $state('');
	let key = newKey();
	let gallery: HTMLInputElement;
	const typed = $derived(text.trim());
	const list = $derived(usual ? (typed ? usual.recent : usual[tab]) : []);

	async function loadUsual(q: string) {
		try {
			usual = await call('/api/meals?q=' + encodeURIComponent(q), 'GET', undefined, { retry: false });
		} catch {
			// lista to ułatwienie; zapis działa bez niej
		}
	}
	onMount(() => void loadUsual(''));
	$effect(() => {
		const q = typed;
		const timer = setTimeout(() => void loadUsual(q), 150);
		return () => clearTimeout(timer);
	});

	const at = () => ({ date, time: time || (date === today ? clock() : null) });
	async function send(image: Media | null) {
		const kept = await queue.add({ text: typed, image, ...at() });
		if (!kept) queue.say({ text: ui().t.storageFull, bad: true });
		onClose();
	}
	async function onPhoto(e: Event) {
		const file = (e.currentTarget as HTMLInputElement).files?.[0];
		if (file) await send(await shrinkPhoto(file));
	}
	async function save(run: () => Promise<{ entry: { id: number; name: string } }>) {
		if (busy) return;
		busy = true;
		error = '';
		try {
			const { entry } = await run();
			key = newKey();
			await invalidateAll();
			queue.absorbed++;
			queue.say({
				text: `${ui().t.added}: ${entry.name}`,
				undo: async () => {
					await call(`/api/meals/${entry.id}`, 'DELETE');
					await invalidateAll();
				}
			});
			onClose();
		} catch (e) {
			error = (e as ApiError).status === 0 ? ui().t.offline : ui().t.retryLater;
		} finally {
			busy = false;
		}
	}
	const again = (m: Usual) => save(() => call(`/api/meals/${m.id}/copy`, 'POST', at(), { key }));
	const addProduct = () => {
		const { portions: _p, grams: _g, ...product } = picked!;
		const item = { ...itemFrom(product, grams!, 'i1'), ...(portion ? { portion: { label: portion.label, grams: portion.grams } } : {}) };
		return save(() => call('/api/meals', 'POST', { name: picked!.name, items: [item], source: pickedFrom, ...at() }, { key }));
	};
	function pick(p: Found, from: 'search' | 'barcode') {
		picked = p;
		pickedFrom = from;
		grams = p.grams;
		portion = p.portions.find((x) => x.piece) ?? null;
		if (portion) grams = portion.grams;
		error = '';
	}
	async function onScan(code: string) {
		scanning = false;
		busy = true;
		error = '';
		try {
			const p = toProduct(await call<SearchResult>('/api/food/barcode', 'POST', { barcode: code }));
			if (p) pick(p, 'barcode');
			else error = ui().t.notFoundProduct;
		} catch (e) {
			error = (e as ApiError).status === 404 ? ui().t.notFoundProduct : (e as ApiError).status === 0 ? ui().t.offline : ui().t.retryLater;
		} finally {
			busy = false;
		}
	}
	const stopScan = () => {
		scanning = false;
		if (scan) onClose();
	};
	const modal = (d: HTMLDialogElement) => d.showModal();
</script>

<Sheet title={ui().t.logFood} {onClose} foot={picked ? undefined : foot}>
	{#if picked}
		<div class="picked">
			<p class="big">{picked.name}</p>
			{#if picked.brand}<p class="rh-text">{picked.brand}</p>{/if}
			<AmountPicker bind:grams bind:portion portions={picked.portions} />
			{#if grams && picked.per100.kcal != null}
				{@const k = grams / 100}
				<p class="rh-num sums"><strong>{ui().num(picked.per100.kcal * k)} kcal</strong>
					{#each ['protein', 'carbs', 'fat'] as const as m (m)}<span class="{m}-c">{ui().t[m]} {ui().num(picked.per100[m] == null ? null : picked.per100[m]! * k, 1)}</span>{/each}
				</p>
			{/if}
			{#if error}<p class="rh-text error" role="alert">{error}</p>{/if}
			<div class="rh-row"><button class="rh-btn main grow" onclick={addProduct} disabled={!grams || busy}>{ui().t.add}</button><button class="rh-btn bare" onclick={() => (picked = null)}>{ui().t.back}</button></div>
		</div>
	{:else}
		{#if error}<p class="rh-text error" role="alert">{error}</p>{/if}
		{#if list.length}
			{#if !typed}
				<div class="rh-row tabs">
					{#each ['recent', 'frequent'] as const as k (k)}<button class="rh-btn bare" class:on={tab === k} aria-pressed={tab === k} onclick={() => (tab = k)}>{ui().t[k]}</button>{/each}
				</div>
			{/if}
			<ul class="rh-list">
				{#each typed ? list.slice(0, 4) : list as m (m.id)}
					<li>
						<button class="usual" onclick={() => again(m)} disabled={busy} aria-label="{ui().t.again}: {m.name}">
							<span class="name">{m.name}</span><span class="rh-num">{ui().num(m.calories)}</span><Plus size={18} />
						</button>
					</li>
				{/each}
			</ul>
		{:else if !typed && usual}<p class="rh-text">{ui().t.nothingYet}</p>{/if}
		<ProductSearch query={typed.length > 60 ? '' : typed} onPick={(p) => pick(p, 'search')} />
	{/if}
</Sheet>

{#snippet foot()}
	<form class="foot" onsubmit={(e) => (e.preventDefault(), typed.length > 2 && send(null))}>
		<div class="rh-row">
			{#if recording}<p class="rh-text grow listening" role="status">{ui().t.listening}…</p>
			{:else}<textarea class="rh-field" rows={2} bind:value={text} placeholder={ui().t.whatAte} aria-label={ui().t.whatAte} maxlength="1000" enterkeyhint="send" onkeydown={(e) => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), typed.length > 2 && send(null))}></textarea>{/if}
			<VoiceButton bind:recording onVoice={send} onProblem={(t) => (error = t)} />
		</div>
		{#if typed.length > 2}<button class="rh-btn main">{ui().t.send}</button>
		{:else}
			<div class="rh-row ways">
				<button type="button" class="rh-btn grow" onclick={onCamera}><Camera size={19} />{ui().t.photo}</button>
				<button type="button" class="rh-btn grow" onclick={() => gallery.click()}><ImageIcon size={19} />{ui().t.gallery}</button>
				<button type="button" class="rh-btn square" onclick={() => (scanning = true)} aria-label={ui().t.barcode} title={ui().t.barcode}><ScanBarcode size={20} /></button>
			</div>
		{/if}
		<div class="rh-row when">
			<input class="rh-num" type="date" bind:value={date} max={today} required aria-label={ui().t.day} />
			<input class="rh-num" type="time" bind:value={time} aria-label={ui().t.time} />
			{#if !time && date === today}<span class="rh-text">{ui().t.now}</span>{/if}
		</div>
		<input bind:this={gallery} type="file" accept="image/*" hidden onchange={onPhoto} />
	</form>
{/snippet}

{#if scanning}
	<dialog class="scan" {@attach modal} oncancel={stopScan}><BarcodeScanner {onScan} onClose={stopScan} /></dialog>
{/if}

<style>
	.foot { display: flex; flex-direction: column; gap: 0.6rem; margin: 0; }
	textarea { resize: none; }
	.grow { flex: 1; }
	.listening, .error { color: var(--bad-text); }
	.ways .rh-btn { padding: 0 0.6rem; }
	.when { color: var(--text-3); min-height: 44px; }
	.when input { min-height: 44px; padding: 0 0.3rem 0 0; border: 0; background: none; color: var(--text-2); font-family: var(--ui); font-size: 0.95rem; }
	.tabs { margin-left: -1rem; }
	.usual { display: flex; align-items: center; gap: 0.8rem; width: 100%; min-height: 50px; padding: 0.35rem 0; border: 0; border-radius: 0; background: none; color: var(--text-1); text-align: left; font-weight: inherit; }
	.usual :global(svg) { color: var(--kcal); flex: none; }
	.name { flex: 1; min-width: 0; font-family: var(--sentence); font-size: 1.1rem; line-height: 1.2; }
	.picked { display: flex; flex-direction: column; gap: 0.8rem; }
	.big { margin: 0; font-size: 1.2rem; }
	.sums { display: flex; flex-wrap: wrap; gap: 0.2rem 1rem; margin: 0; font-size: 0.95rem; }
	.scan { width: 100%; height: 100%; max-width: none; max-height: none; margin: 0; padding: 0; border: 0; background: #050b0b; }
</style>
