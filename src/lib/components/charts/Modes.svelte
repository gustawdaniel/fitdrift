<script lang="ts" generics="T extends string">
	/** Przełącznik trybu wykresu i okresu dla widoków w czasie. */
	let { modes, mode = $bindable(), year = $bindable(), days, showYear = true }: { modes: { key: T; label: string }[]; mode: T; year: boolean; days: number; showYear?: boolean } = $props();
</script>

<div class="bar">
	<div role="group" aria-label="Tryb wykresu">{#each modes as m (m.key)}<button class:on={mode === m.key} aria-pressed={mode === m.key} onclick={() => (mode = m.key)}>{m.label}</button>{/each}</div>
	{#if showYear}<div role="group" aria-label="Okres"><button class:on={!year} aria-pressed={!year} onclick={() => (year = false)}>{days} dni</button><button class:on={year} aria-pressed={year} onclick={() => (year = true)}>Rok</button></div>{/if}
</div>

<style>
	.bar { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0.5rem; margin-bottom: 0.7rem; }
	.bar div { display: inline-flex; padding: 0.2rem; border-radius: 999px; background: var(--bg); border: 1px solid var(--border); }
	button { padding: 0.35rem 0.8rem; border: 0; border-radius: 999px; background: none; color: var(--text-3); font-size: 0.8rem; }
	button.on { background: var(--surface-2); color: var(--text-1); font-weight: 600; }
</style>
