<script lang="ts">
	/** Róża witamin i minerałów: długość płatka = średnio na dzień względem normy. Płatek bez wypełnienia = za mało danych, nie zero. */
	import type { NutrientMean } from '../../chartData';
	import { nutrientCourse, type NutrientDay } from '../../evolution';
	import { dayName, dial, num, sector } from './format';
	import Modes from './Modes.svelte';
	import NutrientStrips from './NutrientStrips.svelte';
	import NutrientTunnel from './NutrientTunnel.svelte';

	let { nutrients, history, from, days }: { nutrients: NutrientMean[]; history: NutrientDay[]; from: string; days: number } = $props();
	let mode = $state<'mean' | 'time' | 'space'>('mean');
	let whole = $state(false);
	const points = $derived(nutrientCourse(whole ? history : history.filter((d) => d.date >= from), nutrients));
	let moved = $state<number | null>(null);
	$effect(() => {
		void points;
		moved = null;
	});
	const moment = $derived(Math.min(points.length - 1, moved ?? points.length - 1));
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

<Modes modes={[{ key: 'mean', label: 'Średnia' }, { key: 'time', label: 'W czasie' }, { key: 'space', label: '3D' }]} bind:mode bind:year={whole} {days} showYear={mode !== 'mean'} />
{#if mode !== 'mean'}
	{#if points.length > 2}
		{@const now = points[moment]}
		{@const met = nutrients.filter((n, k) => now.part[k] != null && (n.limit ? now.part[k]! <= 1 : now.part[k]! >= 1)).length}
		<p class="read"><b>Tydzień do {dayName(now.date)}</b><br />
			{#if mode === 'space' && picked != null}{nutrients[picked].label}: {now.part[picked] == null ? 'za mało danych' : `${num(now.part[picked]! * 100)}% ${nutrients[picked].limit ? 'limitu' : 'normy'}`}{:else}w normie {met} z {now.part.filter((v) => v != null).length} składników, dla których są dane{/if}
		</p>
		{#if mode === 'time'}
			<NutrientStrips defs={nutrients} {points} bind:at={() => moment, (v) => (moved = v)} />
		{:else}
			<NutrientTunnel defs={nutrients} {points} focus={picked} bind:at={() => moment, (v) => (moved = v)} valueText="{now.date}, w normie {met}" />
			<div class="chips" role="group" aria-label="Wyróżnij składnik">{#each nutrients as n, k (n.key)}<button class:on={picked === k} aria-pressed={picked === k} onclick={() => (picked = picked === k ? null : k)}>{n.label}</button>{/each}</div>
		{/if}
		<p class="ramp"><span>daleko od normy</span><i></i><span>w normie</span></p>
		<p class="note">{#if mode === 'space'}Każda płetwa to jeden składnik, a jej wysokość to część normy. Przezroczysta rura wyznacza 100%.{:else}Pozioma kreska to 100% normy.{/if}{' '}Wartości to średnia z 7 zapisanych dni, obcięta na 150%; przy sodzie norma jest limitem. Przerwa znaczy, że za mało wpisów ma tę wartość, a nie że było jej zero.</p>
	{:else}<p class="note">Za mało zapisanych dni, żeby pokazać zmiany w czasie.</p>{/if}
{:else}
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
{/if}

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
	.chips { display: flex; flex-wrap: wrap; gap: 0.3rem; margin-top: 0.7rem; }
	.chips button { padding: 0.3rem 0.65rem; border-radius: 999px; font-size: 0.75rem; color: var(--text-2); background: var(--surface-2); border-color: var(--border); }
	.chips button.on { color: var(--text-1); border-color: var(--text-1); }
	.ramp { display: flex; align-items: center; justify-content: center; gap: 0.5rem; margin: 0.7rem 0 0; color: var(--text-2); font-size: 0.78rem; }
	.ramp i { width: 110px; height: 6px; border-radius: 3px; background: linear-gradient(90deg, var(--fat), var(--good)); }
	.note { margin: 0.6rem 0 0; color: var(--text-3); font-size: 0.75rem; line-height: 1.45; }
</style>
