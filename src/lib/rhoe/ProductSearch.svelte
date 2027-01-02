<script lang="ts">
	import { ApiError, call } from './api';
	import { useUi } from './msgs';
	import { toProduct, type Found, type SearchResult } from './products';

	let { query, onPick }: { query: string; onPick: (p: Found) => void } = $props();
	const ui = useUi();
	let results = $state<Found[] | null>(null);
	let note = $state('');

	$effect(() => {
		const q = query.trim();
		results = null;
		note = '';
		if (q.length < 2) return;
		let stale = false;
		note = ui().t.searching;
		const timer = setTimeout(async () => {
			try {
				const d = await call<{ results: SearchResult[] }>('/api/food/search', 'POST', { query: q.slice(0, 200) }, { retry: false });
				if (stale) return;
				results = d.results.map(toProduct).filter((p): p is Found => p !== null).slice(0, 20);
				note = results.length ? '' : ui().t.noResults;
			} catch (e) {
				if (!stale) note = (e as ApiError).status === 0 ? ui().t.offline : ui().t.retryLater;
			}
		}, 350);
		return () => {
			stale = true;
			clearTimeout(timer);
		};
	});
</script>

<p class="rh-text note" role="status">{note}</p>
{#if results?.length}
	<ul class="rh-list">
		{#each results as p, i (i)}
			<li>
				<button class="hit" onclick={() => onPick(p)}>
					<span class="name">{p.name}{#if p.brand}<small>{p.brand}</small>{/if}</span>
					<span class="rh-num kcal">{p.per100.kcal == null ? ui().t.noKcal : `${ui().num(p.per100.kcal)} kcal`}<small>100 g</small></span>
				</button>
			</li>
		{/each}
	</ul>
{/if}

<style>
	.note:empty { display: none; }
	.note { padding: 0.5rem 0; }
	.hit { display: flex; width: 100%; min-height: 52px; align-items: center; justify-content: space-between; gap: 1rem; padding: 0.4rem 0; border: 0; border-radius: 0; background: none; color: var(--text-1); text-align: left; font-weight: inherit; }
	.name { min-width: 0; overflow-wrap: anywhere; font-family: var(--sentence); font-size: 1.05rem; }
	small { display: block; color: var(--text-3); font-size: 0.82rem; }
	.kcal { flex: none; text-align: right; font-size: 0.9rem; }
</style>
