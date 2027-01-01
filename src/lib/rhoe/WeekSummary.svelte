<script lang="ts">
	import Beef from '@lucide/svelte/icons/beef';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import Droplet from '@lucide/svelte/icons/droplet';
	import Wheat from '@lucide/svelte/icons/wheat';
	import Flame from '../components/KcalIcon.svelte';
	import type { weekSummary } from '../week';
	import { useUi } from './msgs';

	/** Rząd kafelków tygodnia: dni w celu i średnia. */
	let { summary }: { summary: NonNullable<ReturnType<typeof weekSummary>> } = $props();
	const ui = useUi();
	const ICONS = { kcal: Flame, protein: Beef, carbs: Wheat, fat: Droplet };
	const name = (k: keyof typeof ICONS) => (k === 'kcal' ? ui().t.calories : ui().t[k]);
	const unit = (k: keyof typeof ICONS) => (k === 'kcal' ? 'kcal' : 'g');
</script>

<section class="week" aria-label={ui().t.weekGoals}>
	<ul class="rh-num">
		{#each summary.metrics as m (m.key)}
			{@const Icon = ICONS[m.key]}
			<li>
				<span class="icon" style:color="var(--{m.key})"><Icon size={17} /></span><span class="rh-sr">{name(m.key)}:</span>
				<strong>{#if m.ok == null || !summary.of}–{:else}{m.ok}<small>/{summary.of}</small>{/if}</strong>
				<span class="avg">{ui().num(m.avg)} {unit(m.key)}</span>
			</li>
		{/each}
		<li class="all">
			<span class="icon"><CircleCheck size={17} /></span>
			<strong>{#if !summary.of}–{:else}{summary.all}<small>/{summary.of}</small>{/if}</strong>
			<span class="avg">{ui().t.allGoals}</span>
		</li>
	</ul>
	<p>{summary.of ? ui().t.weekNote : ui().t.weekNoteToday}</p>
</section>

<style>
	.week { margin-bottom: 1rem; }
	ul { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); }
	li { display: flex; flex-direction: column; align-items: center; gap: 0.2rem; min-width: 0; text-align: center; }
	li + li { border-left: 1px solid var(--grid); }
	.icon { line-height: 0; margin-bottom: 0.15rem; }
	.all .icon { color: var(--good); }
	strong { font-size: 1.2rem; line-height: 1.2; }
	small { color: var(--text-3); font-size: 0.82rem; font-weight: 300; }
	.avg { color: var(--text-2); font-size: clamp(0.66rem, 3vw, 0.8rem); white-space: nowrap; }
	p { margin: 0.8rem 0 0; color: var(--text-3); font-size: 0.74rem; text-align: center; }
</style>
