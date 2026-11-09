<script lang="ts">
	import Beef from '@lucide/svelte/icons/beef';
	import Wheat from '@lucide/svelte/icons/wheat';
	import Droplet from '@lucide/svelte/icons/droplet';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import CircleX from '@lucide/svelte/icons/circle-x';
	import CircleDashed from '@lucide/svelte/icons/circle-dashed';
	/**
	 * Kafel makroskładnika: kolor = tożsamość makro, status celu = zielony ✓ / czerwony ✗.
	 * Skala pozwala na przekroczenie: cel stoi na ~80% paska, nadwyżka czerwona za kreską.
	 */
	let {
		name,
		macro,
		value,
		target,
		kind,
		inProgress = false
	}: {
		name: string;
		macro: 'protein' | 'carbs' | 'fat';
		value: number;
		target: number | null;
		kind: 'min' | 'max';
		inProgress?: boolean;
	} = $props();

	const scaleMax = $derived(target == null ? Math.max(value, 1) : Math.max(target * 1.25, value * 1.04));
	const pct = (v: number) => Math.min(100, (v / scaleMax) * 100);
	const over = $derived(target != null && kind === 'max' && value > target);
	const met = $derived(target != null && (kind === 'max' ? value <= target : value >= target));
	const status = $derived<'good' | 'bad' | 'progress' | 'none'>(
		target == null ? 'none' : met ? 'good' : kind === 'min' && inProgress ? 'progress' : 'bad'
	);
	const fmt = (n: number) => Math.round(n).toLocaleString('pl-PL');
	const Icon = $derived({ protein: Beef, carbs: Wheat, fat: Droplet }[macro]);
</script>

<div class="tile {macro}">
	<div class="top">
		<span class="name"><Icon size={15} strokeWidth={2.25} />{name}</span>
		{#if target != null}<span class="pct">{Math.round((value / target) * 100)}%</span>{/if}
	</div>
	<div class="val"><strong>{fmt(value)}</strong><span>g</span></div>
	<div class="track">
		{#if over && target != null}
			<div class="fill" style:width="{pct(target)}%"></div>
			<div class="fill overflow" style:left="calc({pct(target)}% + 2px)" style:width="calc({pct(value) - pct(target)}% - 2px)"></div>
		{:else}
			<div class="fill" style:width="{pct(value)}%"></div>
		{/if}
		{#if target != null}<div class="tick" style:left="{pct(target)}%"></div>{/if}
	</div>
	<div class="status {status}" title={target == null ? 'Brak celu' : `${kind === 'max' ? 'limit' : 'minimum'} ${fmt(target)} g`}>
		{#if target == null}
			<CircleDashed size={14} /><span class="muted">—</span>
		{:else if met}
			<CircleCheck size={14} strokeWidth={2.5} />{kind === 'max' ? fmt(target - value) : `+${fmt(value - target)}`} g
		{:else if kind === 'min' && inProgress}
			<CircleDashed size={14} strokeWidth={2.5} />−{fmt(target - value)} g
		{:else}
			<CircleX size={14} strokeWidth={2.5} />{kind === 'max' ? `+${fmt(value - target)}` : `−${fmt(target - value)}`} g
		{/if}
	</div>
</div>

<style>
	.tile { --c: var(--text-3); background: var(--surface-2); border-radius: 16px; padding: 0.75rem 0.75rem 0.65rem; border: 1px solid var(--border); min-width: 0; position: relative; overflow: hidden; }
	.tile::before { content: ''; position: absolute; inset: 0 0 auto 0; height: 3px; background: var(--c); }
	.tile.protein { --c: var(--protein); }
	.tile.carbs { --c: var(--carbs); }
	.tile.fat { --c: var(--fat); }
	.top { display: flex; justify-content: space-between; align-items: center; gap: 0.25rem; }
	.name { display: inline-flex; align-items: center; gap: 0.35rem; font-size: 0.78rem; font-weight: 600; color: var(--text-2); }
	.name :global(svg) { color: var(--c); }
	.pct { font-size: 0.72rem; color: var(--text-3); font-variant-numeric: tabular-nums; }
	.val { margin: 0.35rem 0 0.5rem; display: flex; align-items: baseline; gap: 0.15rem; }
	.val strong { font-size: 1.55rem; line-height: 1; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
	.val span { color: var(--text-3); font-size: 0.85rem; }
	.track { position: relative; height: 7px; border-radius: 4px; background: var(--track); }
	.fill { position: absolute; top: 0; bottom: 0; left: 0; border-radius: 4px; background: var(--c); transition: width 0.3s ease; }
	.fill.overflow { background: var(--bad); }
	.tick { position: absolute; top: -3px; bottom: -3px; width: 2px; margin-left: -1px; background: var(--text-1); border-radius: 1px; }
	.status { display: flex; align-items: center; gap: 0.3rem; margin-top: 0.5rem; font-size: 0.78rem; font-weight: 600; color: var(--text-3); white-space: nowrap; font-variant-numeric: tabular-nums; }
	.status.good { color: var(--good); }
	.status.bad { color: var(--bad-text); }
	.muted { font-weight: 400; }
	@media (max-width: 420px) {
		.pct { display: none; }
		.tile { padding: 0.7rem 0.6rem 0.6rem; }
	}
</style>
