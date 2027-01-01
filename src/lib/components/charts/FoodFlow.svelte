<script lang="ts">
	/** Skąd biorą się kalorie: produkty po lewej, makra po prawej, grubość wstęgi = kcal. */
	import type { FoodSum } from '../../chartData';
	import { num } from './format';

	let { foods, days }: { foods: FoodSum[]; days: number } = $props();
	const SIDES = [
		{ key: 'protein', label: 'Białko' },
		{ key: 'carbs', label: 'Węgle' },
		{ key: 'fat', label: 'Tłuszcz' },
		{ key: 'rest', label: 'Inne' }
	] as const;
	const color = (k: string) => (k === 'rest' ? 'var(--text-3)' : `var(--${k})`);
	let width = $state(340);
	const H = $derived(Math.max(300, foods.length * 44));
	const total = $derived(foods.reduce((s, f) => s + f.kcal, 0) || 1);
	const sides = $derived(SIDES.map((s) => ({ ...s, v: foods.reduce((n, f) => n + f[s.key], 0) })).filter((s) => s.v > total * 0.01));
	const GAP = 14;
	const flow = $derived.by(() => {
		const k = (H - GAP * (foods.length - 1)) / total;
		const kr = (H - 26 * (sides.length - 1)) / total;
		let yr = 0;
		const right = sides.map((s) => {
			const node = { ...s, y: yr, h: s.v * kr, used: 0 };
			yr += node.h + 26;
			return node;
		});
		let yl = 0;
		const [x0, x1] = [5, width - 5];
		const c = (x0 + x1) / 2;
		const left = foods.map((f, i) => {
			const node = { f, i, y: yl, h: Math.max(1, f.kcal * k) };
			let at = yl;
			const ribbons = right.flatMap((r) => {
				const v = f[r.key];
				if (v < total * 0.001) return [];
				const [a0, a1] = [at, (at += v * k)];
				const [b0, b1] = [r.y + r.used, r.y + (r.used += v * kr)];
				return [{ key: r.key, d: `M${x0},${a0}C${c},${a0} ${c},${b0} ${x1},${b0}L${x1},${b1}C${c},${b1} ${c},${a1} ${x0},${a1}Z` }];
			});
			yl += node.h + GAP;
			return { ...node, ribbons };
		});
		return { left, right };
	});
	let picked = $state<number | null>(null);
	$effect(() => {
		void foods;
		picked = null;
	});
	const one = $derived(picked == null ? null : (foods[picked] ?? null));
	const name = (f: FoodSum) => (f.others ? `Pozostałe (${f.others})` : f.name);
	const cut = (s: string) => {
		const n = Math.max(12, Math.floor(width / 15));
		return s.length > n ? `${s.slice(0, n - 1)}…` : s;
	};
	const share = (v: number, of: number) => `${num((v / of) * 100)}%`;
</script>

<p class="read">
	{#if one}<b>{name(one)}</b> {num(one.kcal / Math.max(1, days))} kcal dziennie, {share(one.kcal, total)} całości. Z tego {sides.filter((s) => one[s.key] > one.kcal * 0.01).map((s) => `${s.label.toLowerCase()} ${share(one[s.key], one.kcal)}`).join(', ')}.
	{:else}Dotknij produktu, by zobaczyć, co wnosi.{/if}
</p>
<div bind:clientWidth={width}>
	<svg {width} height={H}>
		<defs>
			{#each sides as s (s.key)}<linearGradient id="flow-{s.key}"><stop offset="0" style:stop-color={color(s.key)} stop-opacity=".16" /><stop offset="1" style:stop-color={color(s.key)} stop-opacity=".78" /></linearGradient>{/each}
		</defs>
		{#each flow.left as l (l.i)}
			<g class:dim={one && picked !== l.i}>
				{#each l.ribbons as r (r.key)}<path d={r.d} fill="url(#flow-{r.key})" />{/each}
			</g>
		{/each}
		<g class="glow">
			{#each flow.right as r (r.key)}<rect x={width - 5} y={r.y} width="5" height={r.h} rx="2" style:fill={color(r.key)} />{/each}
		</g>
		{#each flow.left as l (l.i)}
			<g class="food" class:dim={one && picked !== l.i} role="button" tabindex="0" aria-pressed={picked === l.i} aria-label="{name(l.f)}, {share(l.f.kcal, total)} kalorii" onclick={() => (picked = picked === l.i ? null : l.i)} onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), (picked = picked === l.i ? null : l.i))}>
				<rect class="hit" x="0" y={l.y + l.h / 2 - Math.max(l.h + GAP, 30) / 2} width={width * 0.55} height={Math.max(l.h + GAP, 30)} />
				<rect class="node" x="0" y={l.y} width="5" height={l.h} rx="2" />
				<text x="12" y={Math.min(H - 7, Math.max(8, l.y + l.h / 2))} dy=".34em">{cut(name(l.f))} <tspan>{share(l.f.kcal, total)}</tspan></text>
			</g>
		{/each}
		{#each flow.right as r (r.key)}<text x={width - 12} y={Math.min(H - 7, Math.max(8, r.y + r.h / 2))} dy=".34em" text-anchor="end">{r.label} <tspan>{share(r.v, total)}</tspan></text>{/each}
	</svg>
</div>

<style>
	.read { min-height: 2.9em; margin: 0 0 0.7rem; color: var(--text-2); font-size: 0.88rem; line-height: 1.45; }
	b { color: var(--text-1); }
	svg { display: block; overflow: visible; }
	path { transition: opacity 0.15s; }
	.glow { filter: var(--mark-glow, none); }
	.dim { opacity: 0.18; }
	.food { cursor: pointer; outline: none; }
	.food.dim { opacity: 0.55; }
	.food:focus-visible text { text-decoration: underline; }
	.hit { fill: transparent; }
	.node { fill: var(--text-1); }
	text { fill: var(--text-1); font-size: 13px; paint-order: stroke; stroke: var(--bg); stroke-width: 4px; stroke-linejoin: round; pointer-events: none; }
	tspan { fill: var(--text-2); font-size: 11.5px; }
</style>
