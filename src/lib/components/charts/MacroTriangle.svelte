<script lang="ts">
	/** Proporcje makr: każdy dzień to punkt w trójkącie, im bliżej rogu, tym więcej energii z tego makra. Trójkąt jest przybliżony do danych. */
	import { dayName, MACROS, num, type MacroKey } from './format';

	import { isGap, mixDays, mixOf, smoothMix, type MacroDay, type Mix } from '../../evolution';
	import MacroPrism from './MacroPrism.svelte';
	import Modes from './Modes.svelte';

	let { series, year, today, targets }: { series: MacroDay[]; year: MacroDay[]; today: string; targets: Record<MacroKey, number | null> } = $props();
	let mode = $state<'flat' | 'space'>('flat');
	let whole = $state(false);
	const all = $derived(mixDays(whole ? year : series, today));
	// rok wygładzamy mocniej, bo tygodniowe wahania zasłaniałyby kierunek
	const span = $derived(all.length > 120 ? 21 : 7);
	const course = $derived(smoothMix(all, span));
	const goal = $derived(targets.protein != null && targets.carbs != null && targets.fat != null ? mixOf(targets as Record<MacroKey, number>) : null);
	// przybliżenie do linii i celu; pojedyncze skrajne dni mogą wypaść poza kadr, ich liczbę podajemy pod wykresem
	const low = $derived.by((): Mix => {
		const fit = [...(course.length ? course : all).map((p) => p.v), ...(goal ? [goal] : [])];
		if (!fit.length) return [0, 0, 0];
		// najwyżej ok. 3% dni z każdej strony poza kadrem
		const edge = (i: number) => all.map((p) => p.v[i]).sort((a, b) => a - b)[Math.floor(all.length * 0.03)] ?? 0;
		return [0, 1, 2].map((i) => Math.max(0, Math.floor(Math.min(Math.min(...fit.map((v) => v[i])) - 0.04, edge(i)) * 50) / 50)) as Mix;
	});
	const points = $derived(all.filter((p) => p.v.every((x, i) => x >= low[i])));
	const outside = $derived(all.length - points.length);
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
	/** kolor = czas: od niebieskiego (najstarsze) do jasnego (najnowsze) */
	const tone = (t: number) => `color-mix(in oklab, var(--text-1) ${Math.round(t * 100)}%, var(--kcal))`;
	const trail = $derived(
		course.slice(1).map((p, i) => {
			const [a, b] = [xy(course[i].v), xy(p.v)];
			const t = (i + 1) / Math.max(1, course.length - 1);
			return { key: p.date, a, b, t, gap: isGap(course[i].date, p.date), turn: (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI };
		})
	);
	/** groty strzałek co równy odcinek drogi, więc nie zbijają się tam, gdzie dieta stała w miejscu */
	const arrows = $derived.by(() => {
		const length = trail.reduce((s, l) => s + Math.hypot(l.b[0] - l.a[0], l.b[1] - l.a[1]), 0);
		const every = Math.max(28, length / 9);
		let gone = every / 2;
		return trail.filter((l) => {
			if (l.gap) return false;
			gone += Math.hypot(l.b[0] - l.a[0], l.b[1] - l.a[1]);
			if (gone < every) return false;
			gone = 0;
			return true;
		});
	});
	const mean = $derived(all.length ? ([0, 1, 2].map((k) => all.reduce((s, p) => s + p.v[k], 0) / all.length) as Mix) : null);
	let picked = $state<number | null>(null);
	$effect(() => {
		void points;
		picked = null;
	});
	let moved = $state<number | null>(null);
	$effect(() => {
		void course;
		moved = null;
	});
	const moment = $derived(Math.min(course.length - 1, moved ?? course.length - 1));
	const space = $derived(mode === 'space' && course.length > 2);
	const one = $derived(picked == null ? null : (points[picked] ?? null));
	const shown = $derived(space ? course[moment].v : (one?.v ?? mean));
	const says = $derived(shown ? MACROS.map((m, i) => `${m.label} ${num(shown[i] * 100)}%`).join(', ') : '');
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

<Modes modes={[{ key: 'flat', label: 'Płasko' }, { key: 'space', label: '3D' }]} bind:mode bind:year={whole} days={series.length} />
{#if shown}
	<div class="read">
		<p><span>{space ? `${span} dni do: ${dayName(course[moment].date)}` : one ? dayName(one.date) : 'Średnio'}</span>{#each MACROS as m, i (m.key)}<b><i style:background="var(--{m.key})"></i>{num(shown[i] * 100)}%</b>{/each}</p>
	</div>
	{#if space}
		<MacroPrism days={points} from={all[0].date} to={all[all.length - 1].date} path={course} {goal} {low} {size} bind:at={() => moment, (v) => (moved = v)} valueText="{course[moment].date}: {says}" />
		<p class="note">Przekrój bryły to trójkąt makr, a jej długość to czas. Linia jest średnią z {span} zapisanych dni i jaśnieje w stronę dziś. Przeciągnij, żeby obrócić; dotknij linii albo przesuń suwak, żeby zobaczyć dany moment.{#if goal}{' '}Przerywana zielona linia to Twój cel.{/if}{#if outside}{' '}Dni poza kadrem: {outside}.{/if}{' '}Kropkowany odcinek to przerwa w zapisach.</p>
	{:else}
	{#if mode === 'space'}<p class="note">Do widoku 3D potrzeba co najmniej 5 zapisanych dni.</p>{/if}
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<svg viewBox="{-PAD} {-PAD} {S + PAD * 2} {TALL + PAD * 2}" tabindex="0" role="slider" aria-label="Proporcje makr" aria-valuemin={0} aria-valuemax={points.length - 1} aria-valuenow={picked ?? 0} aria-valuetext="{one ? one.date : 'średnio'}: białko {num(shown[0] * 100)}%, węgle {num(shown[1] * 100)}%, tłuszcz {num(shown[2] * 100)}%" onpointerdown={point} onpointermove={point} onkeydown={keys}>
		<defs>
			{#each [[S / 2, 0], [0, TALL], [S, TALL]] as c, i (i)}<radialGradient id="tri-{i}" gradientUnits="userSpaceOnUse" cx={c[0]} cy={c[1]} r={S * 0.72}><stop offset="0" style:stop-color="var(--{MACROS[i].key})" stop-opacity=".4" /><stop offset="1" style:stop-color="var(--{MACROS[i].key})" stop-opacity="0" /></radialGradient>{/each}
		</defs>
		{#each [0, 1, 2] as i (i)}<path d="M{S / 2},0L{S},{TALL}L0,{TALL}Z" fill="url(#tri-{i})" />{/each}
		{#each lines as l (l.key)}
			<line x1={l.a[0]} y1={l.a[1]} x2={l.b[0]} y2={l.b[1]} style:stroke="var(--{MACROS[l.macro].key})" />
			{#if l.macro !== 1 || (l.a[0] > 40 && l.a[0] < S - 44)}<text class="tick" x={l.a[0] + [-9, 0, 11][l.macro]} y={l.a[1] + [0, 13, -3][l.macro]} text-anchor="middle" dy=".34em">{l.label}</text>{/if}
		{/each}
		<path class="edge" d="M{S / 2},0L{S},{TALL}L0,{TALL}Z" />
		<g class="glow">{#each points as p, i (p.date)}{@const c = xy(p.v)}<circle cx={c[0]} cy={c[1]} r={picked === i ? 6.5 : points.length > 100 ? 2 : 3} class:sel={picked === i} style:fill={tone(i / points.length)} style:opacity={picked === i ? 1 : 0.45} />{/each}</g>
		<g class="trail">
			{#each trail as l (l.key)}<line x1={l.a[0]} y1={l.a[1]} x2={l.b[0]} y2={l.b[1]} style:stroke={tone(l.t)} style:stroke-width={l.gap ? 1 : 1.3 + l.t * 1.7} stroke-dasharray={l.gap ? '1 5' : undefined} />{/each}
			{#each arrows as l (l.key)}<path d="M-5,-4.5L5,0L-5,4.5Z" transform="translate({(l.a[0] + l.b[0]) / 2},{(l.a[1] + l.b[1]) / 2}) rotate({l.turn})" style:fill={tone(l.t)} />{/each}
			{#if trail.length}{@const end = trail[trail.length - 1].b}<circle cx={end[0]} cy={end[1]} r="5.5" /><text x={end[0] + 9} y={end[1] + 4}>teraz</text>{/if}
		</g>
		{#if goal}{@const g = xy(goal)}<g class="goal"><circle cx={g[0]} cy={g[1]} r="8" /><path d="M{g[0] - 12},{g[1]}h24M{g[0]},{g[1] - 12}v24" /><text x={g[0] + 12} y={g[1] - 9}>cel</text></g>{/if}
		<text x={S / 2} y="-10" text-anchor="middle">Białko</text>
		<text x="-20" y={TALL + 20}>Węgle</text>
		<text x={S + 20} y={TALL + 20} text-anchor="end">Tłuszcz</text>
	</svg>
	{#if course.length > 1}<p class="ramp"><span>{dayName(course[0].date)}</span><i></i><span>{dayName(course[course.length - 1].date)}</span></p>{/if}
	<p class="note">Każda kropka to jeden dzień. Im bliżej rogu, tym większa część energii pochodzi z tego makra. Linia to średnia z {span} zapisanych dni: strzałki pokazują kierunek, a kolor czas. Trójkąt jest przybliżony, więc boki nie zaczynają się od zera{#if outside}{' '}(dni poza kadrem: {outside}){/if}. Kropkowany odcinek to przerwa w zapisach.</p>
	{/if}
{:else}
	<p class="note">Brak dni z makrami w tym okresie.</p>
{/if}

<style>
	p { margin: 0; }
	.read { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; min-height: 44px; margin-bottom: 0.4rem; }
	.read p { display: flex; flex-wrap: wrap; align-items: center; gap: 0.2rem 0.8rem; font-variant-numeric: tabular-nums; }
	.read span { color: var(--text-2); font-size: 0.88rem; }
	.read b { display: inline-flex; align-items: center; gap: 0.35rem; }
	i { width: 9px; height: 9px; border-radius: 3px; }
	svg { display: block; width: 100%; max-width: 480px; margin: 0 auto; cursor: pointer; touch-action: manipulation; overflow: visible; }
	line { stroke-width: 0.7; opacity: 0.35; }
	.edge { fill: none; stroke: var(--border-strong); stroke-width: 1; }
	.trail { pointer-events: none; }
	.trail line { opacity: 1; stroke-linecap: round; }
	.trail path { stroke: var(--surface); stroke-width: 1; }
	.trail circle { fill: var(--text-1); stroke: var(--surface); stroke-width: 2; }
	.trail text { paint-order: stroke; stroke: var(--surface); stroke-width: 3px; }
	.ramp span { white-space: nowrap; }
	.ramp { display: flex; align-items: center; justify-content: center; gap: 0.5rem; color: var(--text-2); font-size: 0.78rem; }
	.ramp i { flex: 0 1 110px; height: 5px; background: linear-gradient(90deg, var(--kcal), var(--text-1)); }
	.glow { filter: var(--mark-glow, none); }
	.sel { stroke: var(--bg); stroke-width: 1.5; }
	.goal { fill: none; stroke: var(--text-1); stroke-width: 1.3; pointer-events: none; }
	text { fill: var(--text-1); font-size: 12px; letter-spacing: 0; stroke: none; }
	.goal text { paint-order: stroke; stroke: var(--bg); stroke-width: 3px; }
	.tick { fill: var(--text-3); font-size: 9.5px; }
	.note { margin-top: 0.6rem; color: var(--text-3); font-size: 0.75rem; line-height: 1.45; }
</style>
