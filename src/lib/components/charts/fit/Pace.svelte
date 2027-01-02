<script lang="ts">
	/** Rozkład tempa chodzenia. */
	import './chart.css';
	import { num } from '../format';

	let { bins }: { bins: number[] } = $props();
	const H = 170;
	let width = $state(600);
	const total = $derived(bins.reduce((a, b) => a + b, 0));
	const top = $derived(Math.max(1, ...bins));
	const mode = $derived(bins.indexOf(top));
	const slot = $derived(width / bins.length);
	const y = $derived((v: number) => H - 22 - (v / top) * (H - 34));
	const range = (i: number) => `${num(i / 2, 1)}–${num((i + 1) / 2, 1)} km/h`;
	let at = $state<number | null>(null);
	const i = $derived(at ?? mode);
	const faster = $derived(bins.slice(i + 1).reduce((a, b) => a + b, 0) / total);
</script>

<div class="fit">
	<p class="what">{#if at == null}Najczęstsze tempo:{' '}{/if}<b>{range(i)}</b>, {num((bins[i] / total) * 100)}% pomiarów<br />szybciej: {num(faster * 100)}%</p>
	<div bind:clientWidth={width}>
		<svg height={H} role="img" aria-label="Rozkład tempa chodzenia" onpointermove={(e) => (at = Math.min(bins.length - 1, Math.max(0, Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left) / slot))))} onpointerleave={() => (at = null)}>
			{#each bins as n, k (k)}
				<rect x={k * slot + 1} width={slot - 2} y={y(n)} height={H - 22 - y(n)} rx="3" fill="var(--carbs)" opacity={i === k ? 1 : 0.5} />
				{#if k % 4 === 0}<text x={k * slot} y={H - 6} text-anchor={k ? 'middle' : 'start'}>{k / 2}{k ? '' : ' km/h'}</text>{/if}
			{/each}
		</svg>
	</div>
	<p class="note">Z {num(total)} pomiarów prędkości zapisanych, gdy Google rozpoznał chodzenie.</p>
</div>
