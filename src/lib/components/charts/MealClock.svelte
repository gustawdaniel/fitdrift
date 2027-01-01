<script lang="ts">
	/** Doba jako zegar: północ na dole, południe na górze. Kropka = posiłek, środek = dawniej, brzeg = dziś; wieniec = średnie kcal o tej porze. */
	import type { ClockMeal } from '../../chartData';
	import { clockTime, dayName, dial, MACROS, num, sector } from './format';

	let { meals, today, days }: { meals: ClockMeal[]; today: string; days: number } = $props();
	const IN = 44;
	const OUT = 112;
	const RIM = 118;
	const age = (date: string) => Math.round((Date.parse(today) - Date.parse(date)) / 864e5);
	const top = $derived(Math.max(1, ...meals.map((m) => m.kcal)));
	const main = (m: ClockMeal) => MACROS.reduce((a, b) => (m[b.key] > m[a.key] ? b : a));
	const dots = $derived(
		meals.map((m) => {
			const [x, y] = dial(m.at / 1440, OUT - (age(m.date) / Math.max(1, days - 1)) * (OUT - IN));
			return { m, x, y, r: 1.6 + Math.sqrt(m.kcal / top) * 4.6, color: m.rest > m.kcal / 2 ? 'var(--text-3)' : `var(--${main(m).key})` };
		})
	);
	const logged = $derived(new Set(meals.map((m) => m.date)).size);
	const bins = $derived.by(() => {
		const out = Array.from({ length: 48 }, () => ({ protein: 0, carbs: 0, fat: 0, rest: 0, kcal: 0 }));
		for (const m of meals) {
			const b = out[Math.min(47, Math.floor(m.at / 30))];
			for (const k of ['protein', 'carbs', 'fat', 'rest', 'kcal'] as const) b[k] += m[k] / Math.max(1, logged);
		}
		return out;
	});
	const peak = $derived(Math.max(1, ...bins.map((b) => b.kcal)));
	const crown = $derived(
		bins.flatMap((b, i) => {
			let r = RIM;
			return (['protein', 'carbs', 'fat', 'rest'] as const).flatMap((k) => {
				if (b[k] < 0.5) return [];
				const from = r;
				r += (b[k] / peak) * 30;
				return [{ key: `${i}${k}`, d: sector((i + 0.08) / 48, (i + 0.92) / 48, from, r), color: k === 'rest' ? 'var(--text-3)' : `var(--${k})` }];
			});
		})
	);
	const V = 158;
	let picked = $state<number | null>(null);
	$effect(() => {
		void meals;
		picked = null;
	});
	const one = $derived(picked == null ? null : (meals[picked] ?? null));
	function point(e: PointerEvent) {
		if (e.type === 'pointermove' && e.pointerType !== 'mouse') return;
		const box = (e.currentTarget as Element).getBoundingClientRect();
		const k = (V * 2) / box.width;
		const [x, y] = [(e.clientX - box.left) * k - V, (e.clientY - box.top) * k - V];
		let best = 16;
		let found: number | null = null;
		dots.forEach((d, i) => {
			const far = Math.hypot(d.x - x, d.y - y) - d.r;
			if (far < best) [best, found] = [far, i];
		});
		picked = found;
	}
	function keys(e: KeyboardEvent) {
		const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
		if (!by || !meals.length) return;
		e.preventDefault();
		picked = ((picked ?? (by > 0 ? -1 : 0)) + by + meals.length) % meals.length;
	}
</script>

<div class="clock">
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<svg viewBox="{-V} {-V} {V * 2} {V * 2}" tabindex="0" role="slider" aria-label="Zegar posiłków" aria-valuemin={0} aria-valuemax={Math.max(0, meals.length - 1)} aria-valuenow={picked ?? 0} aria-valuetext={one ? `${one.date} ${clockTime(one.at)}, ${one.name}, ${num(one.kcal)} kcal` : `${meals.length} posiłków`} onpointerdown={point} onpointermove={point} onkeydown={keys}>
		{#each [IN, (IN + OUT) / 2, OUT] as r (r)}<circle class="ring" {r} />{/each}
		{#each Array.from({ length: 24 }, (_, h) => h) as h (h)}
			{@const a = dial(h / 24, IN)}
			{@const b = dial(h / 24, OUT)}
			{#if h % 3 === 0}<line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />{/if}
		{/each}
		<g class="glow">{#each crown as c (c.key)}<path d={c.d} style:fill={c.color} />{/each}</g>
		<g class="glow">{#each dots as d, i (i)}<circle class="dot" class:dim={one && picked !== i} cx={d.x} cy={d.y} r={d.r} style:fill={d.color} style:opacity={one ? undefined : 0.45 + 0.5 * (1 - age(d.m.date) / days)} />{/each}</g>
		{#if picked != null && dots[picked]}<circle class="sel" cx={dots[picked].x} cy={dots[picked].y} r={dots[picked].r + 3} />{/if}
		{#each [0, 6, 12, 18] as h (h)}
			{@const p = dial(h / 24, OUT - 9)}
			<text x={p[0]} y={p[1]} dy=".34em" text-anchor="middle">{h}</text>
		{/each}
	</svg>
	<div class="mid" aria-hidden="true">{#if one}<b>{clockTime(one.at)}</b>{num(one.kcal)} kcal{:else}<b>{num(meals.length / Math.max(1, logged), 1)}</b>posiłku dziennie{/if}</div>
</div>
<p class="what">{#if one}{dayName(one.date)}: {one.name}{:else}Dotknij kropki, by zobaczyć posiłek{/if}</p>
<p class="legend">{#each MACROS as m (m.key)}<span><i style:background="var(--{m.key})"></i>najwięcej z {m.of}</span>{/each}</p>
<p class="note">Południe jest na górze. Przy brzegu są najnowsze dni, bliżej środka starsze. Większa kropka to więcej kcal, a wieniec pokazuje średnie kcal o danej porze.</p>

<style>
	p { margin: 0; }
	.clock { position: relative; max-width: 460px; margin: 0 auto; }
	svg { display: block; width: 100%; cursor: pointer; touch-action: manipulation; }
	.ring { fill: none; stroke: var(--border-strong); stroke-width: 0.7; }
	line { stroke: var(--grid); stroke-width: 0.8; }
	.glow { filter: var(--mark-glow, none); }
	.dot.dim { opacity: 0.22; }
	.sel { fill: none; stroke: var(--text-1); stroke-width: 1.5; }
	text { fill: var(--text-1); font-size: 11px; letter-spacing: 0; paint-order: stroke; stroke: var(--bg); stroke-width: 3.5px; }
	.mid { position: absolute; left: 50%; top: 50%; width: 24%; transform: translate(-50%, -50%); text-align: center; font-size: 0.72rem; line-height: 1.25; color: var(--text-2); pointer-events: none; }
	.mid b { display: block; font-size: 1.25rem; color: var(--text-1); }
	.what { min-height: 1.5em; text-align: center; font-size: 0.9rem; color: var(--text-1); }
	.legend { display: flex; flex-wrap: wrap; justify-content: center; gap: 0.3rem 0.9rem; margin-top: 0.5rem; font-size: 0.78rem; color: var(--text-2); }
	.legend span { display: inline-flex; align-items: center; gap: 0.35rem; }
	i { width: 9px; height: 9px; border-radius: 50%; }
	.note { margin-top: 0.6rem; color: var(--text-3); font-size: 0.75rem; line-height: 1.45; }
</style>
