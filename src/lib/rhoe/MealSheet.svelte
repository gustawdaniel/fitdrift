<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import Check from '@lucide/svelte/icons/check';
	import Copy from '@lucide/svelte/icons/copy';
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
	const meta = $derived(parseMeta(entry.meta));
	const nutrients = $derived(NUTRIENTS.filter((n) => entry[n.key] != null));
	let busy = $state(false);
	let error = $state('');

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
	{#if meta.review}
		<div class="review"><p class="rh-text">{meta.note ?? ui().t.toReview}</p><button class="rh-btn" disabled={busy} onclick={() => patch([{ op: 'verify' }])}><Check size={18} />{ui().t.looksRight}</button></div>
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
	.review { display: flex; align-items: center; justify-content: space-between; gap: 0.8rem; margin-bottom: 0.7rem; }
	.review .rh-btn { flex: none; }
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
