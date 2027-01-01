<script lang="ts">
	import { NUTRIENTS } from '../nutrients';
	import type { FoodLog } from '../types';
	import { nutrientName, useUi } from './msgs';

	/** Witaminy i minerały dnia na tle dziennej normy, pod nimi cukry, błonnik i tłuszcze. Bez ocen: sam pasek i liczby. */
	let { entries }: { entries: FoodLog[] } = $props();
	const ui = useUi();
	const all = $derived(
		NUTRIENTS.map((n) => {
			const has = entries.filter((e) => e[n.key] != null);
			// brak danych to nie zero: suma z części posiłków jest dolną granicą
			return { ...n, value: has.length ? has.reduce((s, e) => s + e[n.key]!, 0) : null, least: has.length < entries.length };
		})
	);
	const micro = $derived(all.filter((n) => n.group === 'micro'));
	const rest = $derived(all.filter((n) => n.group !== 'micro' && n.value != null));
	const partial = $derived(all.some((n) => n.value != null && n.least));
	const known = $derived(micro.some((n) => n.value != null));
	const digits = (v: number) => (v >= 100 ? 0 : 1);
</script>

{#snippet grid(list: typeof all)}
	<dl class="rh-num">
		{#each list as n (n.key)}
			<div>
				<dt>{nutrientName(ui().lang, n.key, n.label)}</dt>
				{#if n.value == null}<dd class="none">{ui().t.noData}</dd>
				{:else}
					<dd>{#if n.ref}{n.least ? '≥ ' : ''}{Math.round((n.value / n.ref) * 100)}%{/if}</dd>
				{/if}
				<dd class="bar" aria-hidden="true">{#if n.ref && n.value != null}<i style:width="{Math.min(100, (n.value / n.ref) * 100)}%"></i>{/if}</dd>
				<dd class="sub">{#if n.value != null}{n.least ? '≥ ' : ''}{ui().num(n.value, digits(n.value))}{/if}{#if n.ref}{n.value != null ? ' / ' : ''}{n.kind === 'max' ? `${ui().t.limit} ` : ''}{ui().num(n.ref, 1)}{/if} {n.unit}</dd>
			</div>
		{/each}
	</dl>
{/snippet}

<section>
	<h2 class="rh-label">{ui().t.nutrients}</h2>
	{#if known}{@render grid(micro)}{:else}<p class="rh-text">{ui().t.noMicro}</p>{/if}
	{#if rest.length}<h3 class="rh-label">{ui().t.otherNutrients}</h3>{@render grid(rest)}{/if}
	{#if known || rest.length}<p class="rh-text note">{ui().t.refNote}{#if partial}{' '}{ui().t.leastNote}{/if}</p>{/if}
</section>

<style>
	section { margin-top: 1.4rem; }
	h2, h3 { margin: 0 0 0.8rem; }
	h3 { margin-top: 1.3rem; }
	dl { display: grid; grid-template-columns: repeat(auto-fill, minmax(8.6rem, 1fr)); gap: 0.95rem 1.4rem; margin: 0; }
	dl div { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 0.3rem 0.5rem; align-items: baseline; align-content: start; }
	dt { color: var(--text-1); font-size: 0.9rem; }
	dd { margin: 0; font-size: 0.9rem; font-weight: 500; }
	.none { color: var(--text-3); font-size: 0.8rem; font-weight: 300; }
	.bar { grid-column: 1 / -1; height: 4px; background: var(--track); }
	.bar i { display: block; height: 100%; background: #d8dcdc; }
	.sub { grid-column: 1 / -1; color: var(--text-3); font-size: 0.8rem; font-weight: 300; }
	p { margin: 0; }
	.note { margin-top: 1rem; color: var(--text-3); font-size: 0.95rem; line-height: 1.3; }
</style>
