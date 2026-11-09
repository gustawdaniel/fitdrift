<script lang="ts">
	/** Segmentowany pasek udziału makro w kaloriach (B·4, W·4, T·9) + opcjonalne kolorowe etykiety. */
	let {
		protein,
		carbs,
		fat,
		labels = false,
		height = 6
	}: {
		protein: number | null;
		carbs: number | null;
		fat: number | null;
		labels?: boolean;
		height?: number;
	} = $props();

	const parts = $derived.by(() => {
		const p = (protein ?? 0) * 4;
		const c = (carbs ?? 0) * 4;
		const f = (fat ?? 0) * 9;
		const sum = p + c + f;
		if (sum <= 0) return [];
		return [
			{ key: 'protein', share: p / sum },
			{ key: 'carbs', share: c / sum },
			{ key: 'fat', share: f / sum }
		].filter((x) => x.share > 0);
	});
	const g = (v: number | null) => (v == null ? '—' : Math.round(v).toLocaleString('pl-PL'));
</script>

{#if parts.length}
	<div class="bar" style:height="{height}px" aria-hidden="true">
		{#each parts as p (p.key)}
			<span class={p.key} style:flex-grow={p.share}></span>
		{/each}
	</div>
{/if}
{#if labels}
	<div class="labels">
		<span><b class="protein">B</b> {g(protein)} g</span>
		<span><b class="carbs">W</b> {g(carbs)} g</span>
		<span><b class="fat">T</b> {g(fat)} g</span>
	</div>
{/if}

<style>
	.bar { display: flex; gap: 2px; width: 100%; }
	.bar span { flex-basis: 0; min-width: 2px; border-radius: 999px; }
	.bar .protein, b.protein { background: var(--protein); }
	.bar .carbs, b.carbs { background: var(--carbs); }
	.bar .fat, b.fat { background: var(--fat); }
	.labels { display: flex; gap: 0.75rem; margin-top: 0.35rem; font-size: 0.78rem; color: var(--text-2); font-variant-numeric: tabular-nums; }
	b { background: none !important; font-weight: 700; }
	b.protein { color: var(--protein); }
	b.carbs { color: var(--carbs); }
	b.fat { color: var(--fat); }
</style>
