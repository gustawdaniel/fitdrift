<script lang="ts">
	/** Proporcje makr: każdy dzień to punkt w trójkącie, im bliżej rogu, tym więcej energii z tego makra. Trójkąt jest przybliżony do danych. */
	import { dayName, MACROS, num, type MacroKey } from './format';

	interface Day { date: string; kcal: number; protein: number; carbs: number; fat: number; entries: number }
	let { series, today, targets, onOpen }: { series: Day[]; today: string; targets: Record<MacroKey, number | null>; onOpen: (date: string) => void } = $props();
	type Mix = [number, number, number];
	function mix(d: Record<MacroKey, number>): Mix | null {
		const e = [d.protein * 4, d.carbs * 4, d.fat * 9];
		const sum = e[0] + e[1] + e[2];
		return sum > 0 ? [e[0] / sum, e[1] / sum, e[2] / sum] : null;
	}
	const points = $derived(
		series.flatMap((d, i) => {
			const v = d.entries && d.date !== today ? mix(d) : null;
			return v ? [{ d, v, age: (series.length - 1 - i) / series.length }] : [];
		})
	);
	const goal = $derived(targets.protein != null && targets.carbs != null && targets.fat != null ? mix(targets as Record<MacroKey, number>) : null);
	// przybliżenie: każdy bok zaczyna się tuż pod najmniejszym udziałem w danych
	const low = $derived.by((): Mix => {
		const all = [...points.map((p) => p.v), ...(goal ? [goal] : [])];
		if (!all.length) return [0, 0, 0];
		return [0, 1, 2].map((i) => Math.max(0, Math.floor((Math.min(...all.map((v) => v[i])) - 0.02) * 20) / 20)) as Mix;
	});
	const size = $derived(1 - low[0] - low[1] - low[2]);
	const S = 300;
	const TALL = (S * Math.sqrt(3)) / 2;
	// rogi: białko na górze, węgle na dole po lewej, tłuszcz na dole po prawej
	const xy = $derived((v: Mix): [number, number] => {
		const [p, , f] = v.map((x, i) => (x - low[i]) / size);
		return [(f + p / 2) * S, (1 - p) * TALL];
	});
	const lines = $derived.by(() => {
		const step = size > 0.6 ? 0.2 : size > 0.3 ? 0.1 : 0.05;
		const out: { key: string; a: [number, number]; b: [number, number]; label: string; macro: number }[] = [];
		for (let m = 0; m < 3; m++) {
			for (let v = Math.ceil(low[m] / step + 0.001) * step; v < low[m] + size - 0.001; v += step) {
				const [j, k] = [(m + 1) % 3, (m + 2) % 3];
				const end = (full: number, other: number): Mix => {
					const o: Mix = [0, 0, 0];
					o[m] = v;
					o[other] = low[other];
					o[full] = 1 - v - low[other];
					return o;
				};
				out.push({ key: `${m}-${v.toFixed(2)}`, a: xy(end(j, k)), b: xy(end(k, j)), label: `${Math.round(v * 100)}`, macro: m });
			}
		}
		return out;
	});
	const trail = $derived.by(() => {
		let path = '';
		for (let i = 2; i < points.length; i++) {
			const part = points.slice(Math.max(0, i - 6), i + 1);
			const v = [0, 1, 2].map((k) => part.reduce((s, p) => s + p.v[k], 0) / part.length) as Mix;
			path += `${path ? 'L' : 'M'}${xy(v).map((n) => n.toFixed(1)).join(',')}`;
		}
		return path;
	});
	const mean = $derived(points.length ? ([0, 1, 2].map((k) => points.reduce((s, p) => s + p.v[k], 0) / points.length) as Mix) : null);
	let picked = $state<number | null>(null);
	$effect(() => {
		void series;
		picked = null;
	});
	const one = $derived(picked == null ? null : (points[picked] ?? null));
	const shown = $derived(one?.v ?? mean);
	const PAD = 24;
	function point(e: PointerEvent) {
		if (e.type === 'pointermove' && e.pointerType !== 'mouse') return;
		const box = (e.currentTarget as Element).getBoundingClientRect();
		const k = (S + PAD * 2) / box.width;
		const [x, y] = [(e.clientX - box.left) * k - PAD, (e.clientY - box.top) * k - PAD];
		let best = 20;
		points.forEach((p, i) => {
			const c = xy(p.v);
			const far = Math.hypot(c[0] - x, c[1] - y);
			if (far < best) [best, picked] = [far, i];
		});
	}
	function keys(e: KeyboardEvent) {
		const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
		if (!by || !points.length) return;
		e.preventDefault();
		picked = ((picked ?? (by > 0 ? -1 : 0)) + by + points.length) % points.length;
	}
</script>

{#if shown}
	<div class="read">
		<p><span>{one ? dayName(one.d.date) : 'Średnio'}</span>{#each MACROS as m, i (m.key)}<b><i style:background="var(--{m.key})"></i>{num(shown[i] * 100)}%</b>{/each}</p>
		{#if one}<button type="button" onclick={() => onOpen(one.d.date)}>Otwórz dzień</button>{/if}
	</div>
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<svg viewBox="{-PAD} {-PAD} {S + PAD * 2} {TALL + PAD * 2}" tabindex="0" role="slider" aria-label="Proporcje makr" aria-valuemin={0} aria-valuemax={points.length - 1} aria-valuenow={picked ?? 0} aria-valuetext="{one ? one.d.date : 'średnio'}: białko {num(shown[0] * 100)}%, węgle {num(shown[1] * 100)}%, tłuszcz {num(shown[2] * 100)}%" onpointerdown={point} onpointermove={point} onkeydown={keys}>
		<defs>
			{#each [[S / 2, 0], [0, TALL], [S, TALL]] as c, i (i)}<radialGradient id="tri-{i}" gradientUnits="userSpaceOnUse" cx={c[0]} cy={c[1]} r={S * 0.72}><stop offset="0" style:stop-color="var(--{MACROS[i].key})" stop-opacity=".4" /><stop offset="1" style:stop-color="var(--{MACROS[i].key})" stop-opacity="0" /></radialGradient>{/each}
		</defs>
		{#each [0, 1, 2] as i (i)}<path d="M{S / 2},0L{S},{TALL}L0,{TALL}Z" fill="url(#tri-{i})" />{/each}
		{#each lines as l (l.key)}
			<line x1={l.a[0]} y1={l.a[1]} x2={l.b[0]} y2={l.b[1]} style:stroke="var(--{MACROS[l.macro].key})" />
			<text class="tick" x={l.a[0] + [-9, 0, 11][l.macro]} y={l.a[1] + [0, 13, -3][l.macro]} text-anchor="middle" dy=".34em">{l.label}</text>
		{/each}
		<path class="edge" d="M{S / 2},0L{S},{TALL}L0,{TALL}Z" />
		{#if trail}<path class="trail" d={trail} />{/if}
		<g class="glow">{#each points as p, i (p.d.date)}{@const c = xy(p.v)}<circle cx={c[0]} cy={c[1]} r={picked === i ? 6.5 : 4} class:sel={picked === i} style:opacity={picked === i ? 1 : one ? 0.4 : 0.95 - 0.6 * p.age} />{/each}</g>
		{#if goal}{@const g = xy(goal)}<g class="goal"><circle cx={g[0]} cy={g[1]} r="8" /><path d="M{g[0] - 12},{g[1]}h24M{g[0]},{g[1] - 12}v24" /><text x={g[0] + 12} y={g[1] - 9}>cel</text></g>{/if}
		<text x={S / 2} y="-10" text-anchor="middle">Białko</text>
		<text x="-20" y={TALL + 20}>Węgle</text>
		<text x={S + 20} y={TALL + 20} text-anchor="end">Tłuszcz</text>
	</svg>
	<p class="note">Każda kropka to jeden dzień, jaśniejsze są nowsze. Im bliżej rogu, tym większa część energii pochodzi z tego makra. Linia to średnia z 7 zapisanych dni. Trójkąt jest przybliżony do Twoich danych, więc boki nie zaczynają się od zera.</p>
{:else}
	<p class="note">Brak dni z makrami w tym okresie.</p>
{/if}

<style>
	p { margin: 0; }
	.read { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; min-height: 44px; margin-bottom: 0.4rem; }
	.read p { display: flex; flex-wrap: wrap; align-items: center; gap: 0.2rem 0.8rem; font-variant-numeric: tabular-nums; }
	.read span { color: var(--text-2); font-size: 0.88rem; }
	.read b { display: inline-flex; align-items: center; gap: 0.35rem; }
	.read button { flex: none; min-height: 44px; }
	i { width: 9px; height: 9px; border-radius: 3px; }
	svg { display: block; width: 100%; max-width: 480px; margin: 0 auto; cursor: pointer; touch-action: manipulation; overflow: visible; }
	line { stroke-width: 0.7; opacity: 0.35; }
	.edge { fill: none; stroke: var(--border-strong); stroke-width: 1; }
	.trail { fill: none; stroke: var(--text-1); stroke-width: 1.3; opacity: 0.55; stroke-linejoin: round; }
	.glow { filter: var(--mark-glow, none); }
	.glow circle { fill: var(--text-1); }
	.sel { stroke: var(--bg); stroke-width: 1.5; }
	.goal { fill: none; stroke: var(--text-1); stroke-width: 1.3; pointer-events: none; }
	text { fill: var(--text-1); font-size: 12px; letter-spacing: 0; stroke: none; }
	.goal text { paint-order: stroke; stroke: var(--bg); stroke-width: 3px; }
	.tick { fill: var(--text-3); font-size: 9.5px; }
	.note { margin-top: 0.6rem; color: var(--text-3); font-size: 0.75rem; line-height: 1.45; }
</style>
