<script lang="ts">
	import Beef from '@lucide/svelte/icons/beef';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import Droplet from '@lucide/svelte/icons/droplet';
	import Wheat from '@lucide/svelte/icons/wheat';
	import Flame from '../components/KcalIcon.svelte';
	import { useUi } from './msgs';

	/** Rząd kafelków nad tygodniem i dniem: ikona, liczba (z ilu) i podpis. */
	export interface Tile {
		key: 'kcal' | 'protein' | 'carbs' | 'fat' | 'all';
		value: string;
		of?: string;
		sub: string;
	}
	let { tiles, label, note }: { tiles: Tile[]; label: string; note?: string } = $props();
	const ui = useUi();
	const ICONS = { kcal: Flame, protein: Beef, carbs: Wheat, fat: Droplet, all: CircleCheck };
	const name = (k: Tile['key']) => (k === 'kcal' ? ui().t.calories : k === 'all' ? '' : ui().t[k]);
</script>

<section aria-label={label}>
	<ul class="rh-num" style:--n={tiles.length}>
		{#each tiles as m (m.key)}
			{@const Icon = ICONS[m.key]}
			<li>
				<span class="icon" style:color={m.key === 'all' ? 'var(--good)' : `var(--${m.key})`}><Icon size={17} /></span>{#if name(m.key)}<span class="rh-sr">{name(m.key)}:</span>{/if}
				<strong>{m.value}{#if m.of}<small>/{m.of}</small>{/if}</strong>
				<span class="sub">{m.sub}</span>
			</li>
		{/each}
	</ul>
	{#if note}<p>{note}</p>{/if}
</section>

<style>
	section { margin-bottom: 1rem; }
	ul { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(var(--n), minmax(0, 1fr)); }
	li { display: flex; flex-direction: column; align-items: center; gap: 0.2rem; min-width: 0; text-align: center; }
	li + li { border-left: 1px solid var(--grid); }
	.icon { line-height: 0; margin-bottom: 0.15rem; }
	strong { font-size: 1.2rem; line-height: 1.2; }
	small { color: var(--text-3); font-size: 0.82rem; font-weight: 300; }
	.sub { color: var(--text-2); font-size: clamp(0.66rem, 3vw, 0.8rem); white-space: nowrap; }
	p { margin: 0.8rem 0 0; color: var(--text-3); font-size: 0.74rem; text-align: center; }
</style>
