<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { call } from './api';
	import { useUi } from './msgs';
	import { queue } from './queue.svelte';
	import Sheet from './Sheet.svelte';

	/** Wpisanie wagi: domyślnie na dziś, a inną datę można wybrać. */
	let { today, current, last, onClose }: { today: string; current: number | null; last: { date: string; weight: number | null } | null; onClose: () => void } = $props();
	const ui = useUi();
	// svelte-ignore state_referenced_locally
	let text = $state(current == null ? '' : ui().num(current, 1));
	// svelte-ignore state_referenced_locally
	let date = $state(today);
	let busy = $state(false);
	const value = $derived(Number(text.trim().replace(',', '.')));
	const ok = $derived(value >= 20 && value <= 400 && !!date && date <= today);

	async function save(e: SubmitEvent) {
		e.preventDefault();
		if (!ok || busy) return;
		busy = true;
		try {
			await call('/api/weights', 'POST', { date, weight: value });
			await invalidateAll();
			queue.say({ text: ui().t.weightSaved });
			onClose();
		} catch {
			queue.say({ text: ui().t.retryLater, bad: true });
		} finally {
			busy = false;
		}
	}
</script>

<Sheet title={ui().t.weight} narrow {onClose}>
	<form onsubmit={save}>
		<label class="kg">
			<!-- okienko służy tylko do wpisania tej liczby -->
			<!-- svelte-ignore a11y_autofocus -->
			<input class="rh-field rh-num" autofocus type="text" inputmode="decimal" autocomplete="off" maxlength="6" placeholder={last?.weight != null ? ui().num(last.weight, 1) : ''} bind:value={text} aria-label="{ui().t.weight}, kg" />
			<span>kg</span>
		</label>
		<label class="when"><span>{ui().t.day}</span><input class="rh-field rh-num" type="date" max={today} bind:value={date} /></label>
		{#if last?.weight != null}<p class="rh-text">{ui().t.lastWeight}: {ui().num(last.weight, 1)} kg, {ui().day(last.date, today).toLowerCase()}</p>{/if}
		<button class="rh-btn main" disabled={!ok || busy}>{ui().t.save}</button>
	</form>
</Sheet>

<style>
	form { display: grid; gap: 1rem; }
	label { display: flex; align-items: center; gap: 0.8rem; color: var(--text-2); }
	.kg input { flex: 1; min-width: 0; height: 72px; text-align: center; font-size: 2rem; font-weight: 500; }
	.when { justify-content: space-between; }
	.when input { width: auto; }
	p { margin: 0; color: var(--text-3); }
	button { min-height: 52px; }
</style>
