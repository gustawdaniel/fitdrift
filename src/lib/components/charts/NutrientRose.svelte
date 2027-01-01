<script lang="ts">
	/** Róża witamin i minerałów: długość płatka = średnio na dzień względem normy. Płatek bez wypełnienia = za mało danych, nie zero. */
	import type { NutrientMean } from '../../chartData';
	import { dial, num, sector } from './format';

	let { nutrients }: { nutrients: NutrientMean[] } = $props();
	const ENOUGH = 0.5;
	const R0 = 26;
	const FULL = 78; // promień 100% normy
	const CAP = 1.5;
	const radius = (part: number) => R0 + Math.min(CAP, part) * (FULL - R0);
	const petals = $derived(
		nutrients.map((n, i) => {
			const part = n.mean == null ? null : n.mean / n.ref;
			const [a, b] = [(i + 0.07) / nutrients.length, (i + 0.93) / nutrients.length];
			return { n, i, part, sure: n.known >= ENOUGH, d: part == null ? '' : sector(a, b, R0, Math.max(R0 + 1.5, radius(part))), area: sector(i / nutrients.length, (i + 1) / nutrients.length, R0, radius(CAP) + 26), at: dial((i + 0.5) / nutrients.length, radius(CAP) + 17) };
		})
	);
	let picked = $state<number | null>(null);
	const one = $derived(picked == null ? null : (petals[picked] ?? null));
	const V = 150;
</script>

<p class="read">
	{#if one}<b>{one.n.label}</b>
		{#if one.n.mean == null}brak danych we wpisach{:else}{num(one.n.mean, one.n.mean < 10 ? 1 : 0)} {one.n.unit} dziennie, {num(one.part! * 100)}% {one.n.limit ? 'limitu' : 'normy'} ({num(one.n.ref, 1)} {one.n.unit}). Wartość ma {num(one.n.known * 100)}% zapisanych kalorii.{/if}
	{:else}Dotknij płatka, by zobaczyć wartości.{/if}
</p>
<svg viewBox="{-V} {-V} {V * 2} {V * 2}">
	{#each [0.5, 1, 1.5] as p (p)}<circle r={radius(p)} class:full={p === 1} />{/each}
	<g class="glow">{#each petals as p (p.n.key)}{#if p.d}<path class="petal" class:unsure={!p.sure} class:dim={one && one !== p} d={p.d} />{/if}{/each}</g>
	{#each petals as p (p.n.key)}
		<text x={p.at[0]} y={p.at[1]} dy=".34em" text-anchor="middle" class:none={!p.sure} class:sel={one === p}>{p.n.label}</text>
		<path class="hit" d={p.area} role="button" tabindex="0" aria-pressed={picked === p.i} aria-label="{p.n.label}: {p.part == null ? 'brak danych' : `${num(p.part * 100)}% ${p.n.limit ? 'limitu' : 'normy'}`}" onclick={() => (picked = picked === p.i ? null : p.i)} onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), (picked = picked === p.i ? null : p.i))} />
	{/each}
	<text class="mark" y={-FULL - 5} text-anchor="middle">100%</text>
</svg>
<p class="note">Jasny okrąg to 100% dziennej normy, a przy sodzie limitu. Płatki kończą się na 150%. Sam obrys znaczy, że mniej niż połowa zapisanych kalorii ma tę wartość, więc wynik jest zaniżony.</p>

<style>
	.read { min-height: 2.9em; margin: 0 0 0.3rem; color: var(--text-2); font-size: 0.88rem; line-height: 1.45; }
	b { color: var(--text-1); }
	svg { display: block; width: 100%; max-width: 440px; margin: 0 auto; }
	circle { fill: none; stroke: var(--grid); stroke-width: 0.8; }
	circle.full { stroke: var(--text-1); stroke-width: 1.2; }
	.glow { filter: var(--mark-glow, none); }
	.petal { fill: color-mix(in oklab, var(--kcal) 82%, var(--bg)); stroke: var(--kcal); stroke-width: 0.8; transition: opacity 0.15s; }
	.petal.unsure { fill: color-mix(in oklab, var(--kcal) 10%, transparent); stroke-dasharray: 3 2.5; }
	.petal.dim { opacity: 0.35; }
	.hit { fill: transparent; cursor: pointer; outline: none; }
	.hit:focus-visible { stroke: var(--text-1); }
	text { fill: var(--text-2); font-size: 9.5px; letter-spacing: 0; }
	text.none { fill: var(--text-3); }
	text.sel { fill: var(--text-1); }
	.mark { fill: var(--text-1); font-size: 8.5px; paint-order: stroke; stroke: var(--bg); stroke-width: 3px; }
	.note { margin: 0.6rem 0 0; color: var(--text-3); font-size: 0.75rem; line-height: 1.45; }
</style>
