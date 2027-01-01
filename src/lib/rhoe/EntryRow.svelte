<script lang="ts">
	import { entryState, parseMeta } from '../meal';
	import type { FoodLog } from '../types';
	import { useUi } from './msgs';

	let { entry, onOpen }: { entry: FoodLog; onOpen: (e: FoodLog) => void } = $props();
	const ui = useUi();
	const status = $derived(parseMeta(entry.meta).review ? 'review' : entryState(entry));
</script>

<button class="row" onclick={() => onOpen(entry)}>
	<span class="time rh-num">{entry.eaten_time ?? '–'}</span>
	<span class="name"><span class="text">{entry.name}</span><small class={status}>{ui().t[status]}</small></span>
	<span class="kcal rh-num">{entry.calories == null ? ui().t.noKcal : ui().num(entry.calories)}</span>
</button>

<style>
	.row { display: grid; grid-template-columns: 3.1rem minmax(0, 1fr) auto; gap: 0.5rem; align-items: center; width: 100%; min-height: 54px; padding: 0.4rem 0; border: 0; border-radius: 0; background: none; color: var(--text-1); text-align: left; font-weight: inherit; }
	.time { color: var(--text-3); font-size: 0.85rem; }
	.name { font-family: var(--sentence); font-size: 1.1rem; line-height: 1.2; min-width: 0; }
	.text { display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
	small { display: block; margin-top: 0.1rem; font-size: 0.82rem; color: var(--text-3); }
	.verified { color: var(--text-1); }
	.review, .incomplete { color: var(--carbs); }
	.kcal { font-size: 1rem; }
</style>
