<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import Camera from '@lucide/svelte/icons/camera';
	import Copy from '@lucide/svelte/icons/copy';
	import EyeOff from '@lucide/svelte/icons/eye-off';
	import Trash from '@lucide/svelte/icons/trash';
	import { parseMeta, type MealOp } from '../meal';
	import { NUTRIENTS } from '../nutrients';
	import type { FoodLog } from '../types';
	import { ApiError, call } from './api';
	import IngredientEditor from './IngredientEditor.svelte';
	import { nutrientName, useUi } from './msgs';
	import { queue } from './queue.svelte';
	import Sheet from './Sheet.svelte';

	let { entry, today, onClose }: { entry: FoodLog; today: string; onClose: () => void } = $props();
	const ui = useUi();
	const nutrients = $derived(NUTRIENTS.filter((n) => entry[n.key] != null));
	const hasPhoto = $derived(!!parseMeta(entry.meta).photo_key);
	let busy = $state(false);
	let error = $state('');
	let showPhoto = $state(false);
	let photoError = $state('');
	$effect(() => {
		void entry.id;
		showPhoto = false;
		photoError = '';
	});

	/** Zamykamy dopiero po odświeżeniu: cofnięcie w historii przerywa trwające invalidateAll. */
	async function act(run: () => Promise<void>, close = false) {
		if (busy) return;
		busy = true;
		error = '';
		try {
			await run();
			await invalidateAll();
			if (close) onClose();
		} catch (e) {
			error = (e as ApiError).status === 0 ? ui().t.offline : ui().t.retryLater;
		} finally {
			busy = false;
		}
	}
	const patch = (ops: MealOp[]) => act(async () => void (await call(`/api/meals/${entry.id}`, 'PATCH', { ops })));
	const remove = () =>
		act(async () => {
			const { id, name } = entry;
			await call(`/api/meals/${id}`, 'DELETE');
			queue.say({
				text: `${ui().t.removed}: ${name}`,
				undo: async () => {
					await call(`/api/meals/${id}/restore`, 'POST', {});
					await invalidateAll();
				}
			});
		}, true);
	const again = () =>
		act(async () => {
			const { entry: copy } = await call<{ entry: { id: number } }>(`/api/meals/${entry.id}/copy`, 'POST', {});
			queue.absorbed++;
			queue.say({
				text: ui().t.copied,
				undo: async () => {
					await call(`/api/meals/${copy.id}`, 'DELETE');
					await invalidateAll();
				}
			});
		}, true);
</script>

<Sheet title={entry.name} {onClose}>
	<div class="rh-row when">
		<input class="rh-field rh-num" type="time" value={entry.eaten_time ?? ''} disabled={busy} onchange={(e) => patch([{ op: 'set_time', time: e.currentTarget.value || null }])} aria-label={ui().t.time} />
		<input class="rh-field rh-num" type="date" value={entry.date} max={today} required disabled={busy} onchange={(e) => e.currentTarget.value && e.currentTarget.value !== entry.date && patch([{ op: 'set_date', date: e.currentTarget.value }])} aria-label={ui().t.day} />
	</div>
	{#if error}<p class="rh-text error" role="alert">{error}</p>{/if}
	{#if hasPhoto}
		<div class="photo-box">
			<button
				type="button"
				class="rh-btn"
				aria-expanded={showPhoto}
				onclick={() => {
					showPhoto = !showPhoto;
					photoError = '';
				}}
			>
				{#if showPhoto}<EyeOff size={18} />{ui().t.hidePhoto}{:else}<Camera size={18} />{ui().t.showPhoto}{/if}
			</button>
			{#if showPhoto}
				{#if photoError}
					<p class="rh-text error">{photoError}</p>
				{:else}
					<img
						class="meal-photo"
						src="/api/meals/{entry.id}/photo"
						alt="{ui().t.photoOf}: {entry.name}"
						onerror={() => (photoError = ui().t.photoUnavailable)}
					/>
				{/if}
			{/if}
		</div>
	{/if}
	{#key entry.id}<IngredientEditor {entry} onChanged={() => invalidateAll()} />{/key}
	{#if nutrients.length}
		<details>
			<summary>{ui().t.nutrients}</summary>
			<dl class="rh-num">{#each nutrients as n (n.key)}<div><dt>{nutrientName(ui().lang, n.key, n.label)}</dt><dd>{ui().num(entry[n.key], 1)} {n.unit}</dd></div>{/each}</dl>
		</details>
	{/if}
	<div class="rh-row acts">
		<button class="rh-btn" onclick={again} disabled={busy}><Copy size={18} />{ui().t.duplicate}</button>
		<button class="rh-btn bare danger" onclick={remove} disabled={busy}><Trash size={18} />{ui().t.delete}</button>
	</div>
</Sheet>

<style>
	.when { margin-bottom: 0.7rem; }
	.when input { font-family: var(--ui); font-size: 0.95rem; }
	.error { color: var(--bad-text); margin-bottom: 0.6rem; }
	.photo-box { display: flex; flex-direction: column; align-items: flex-start; gap: 0.5rem; margin-bottom: 0.7rem; }
	.meal-photo { display: block; width: 100%; max-height: 22rem; object-fit: contain; background: #000; }
	details { margin-top: 0.6rem; }
	summary { min-height: 44px; display: flex; align-items: center; cursor: pointer; color: var(--text-2); font-size: 0.95rem; }
	summary::before { content: '+'; width: 1.2rem; color: var(--text-3); }
	details[open] summary::before { content: '−'; }
	dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr)); gap: 0.35rem 1.5rem; margin: 0; font-size: 0.9rem; }
	dl div { display: flex; justify-content: space-between; gap: 0.5rem; }
	dt { color: var(--text-2); }
	dd { margin: 0; }
	.acts { justify-content: space-between; margin-top: 0.9rem; }
</style>
