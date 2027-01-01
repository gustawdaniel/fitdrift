<script lang="ts">
	import Minus from '@lucide/svelte/icons/minus';
	import Plus from '@lucide/svelte/icons/plus';
	import type { Portion } from '../types';
	import { useUi } from './msgs';

	/** Ilość w gramach albo w porcjach produktu. Zawsze oddaje gramy. */
	let { grams = $bindable(), portion = $bindable(), portions = [] }: { grams: number | null; portion: Portion | null; portions?: Portion[] } = $props();
	const ui = useUi();
	const amount = $derived(grams == null ? null : portion ? Math.round((grams / portion.grams) * 100) / 100 : grams);
	const step = $derived(portion ? 0.5 : (grams ?? 0) >= 100 ? 10 : 5);
	const set = (v: number | null) => (grams = v == null || !(v > 0) ? null : Math.round(v * (portion?.grams ?? 1) * 10) / 10);
	function pick(p: Portion | null) {
		portion = p;
		if (p) grams = p.grams;
	}
</script>

<div class="amount">
	<button class="rh-btn square" onclick={() => set(Math.max(step, (amount ?? 0) - step))} aria-label="−"><Minus size={18} /></button>
	<input class="rh-field rh-num" type="number" inputmode="decimal" min="0" step="any" value={amount} oninput={(e) => set(e.currentTarget.valueAsNumber)} aria-label={ui().t.amount} />
	<button class="rh-btn square" onclick={() => set((amount ?? 0) + step)} aria-label="+"><Plus size={18} /></button>
	{#if portions.length}
		<select class="rh-field" aria-label={ui().t.unit} value={portion ? portions.findIndex((p) => p.label === portion?.label) : -1} onchange={(e) => pick(portions[Number(e.currentTarget.value)] ?? null)}>
			<option value={-1}>{ui().t.grams}</option>
			{#each portions as p, i (i)}<option value={i}>{p.label} ({ui().num(p.grams)} g)</option>{/each}
		</select>
	{:else}<span class="rh-text">{portion ? portion.label : 'g'}</span>{/if}
</div>

<style>
	.amount { display: flex; align-items: center; gap: 0.5rem; }
	input { width: 5rem; flex: none; text-align: center; font-family: var(--ui); appearance: textfield; -moz-appearance: textfield; }
	input::-webkit-inner-spin-button { appearance: none; }
	select { min-width: 0; flex: 1; }
</style>
