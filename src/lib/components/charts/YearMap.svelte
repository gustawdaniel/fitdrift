<script lang="ts">
	/** Kalendarz: kratka na dzień, kolumna na tydzień. Im jaśniejsza, tym więcej kcal; pusta ramka = brak wpisów, nie zero. */
	import { dayName, num } from './format';

	let { days, today, onOpen }: { days: { date: string; kcal: number; entries: number }[]; today: string; onOpen: (date: string) => void } = $props();
	const STEPS = [20, 38, 58, 78, 100];
	let width = $state(340);
	const LEFT = 22;
	const weekday = (d: string) => (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7;
	// na telefonie mieści się około pół roku, na szerokim ekranie cały
	const weeks = $derived(Math.min(53, Math.max(8, Math.floor((width - LEFT) / 13))));
	const cell = $derived(Math.min(18, (width - LEFT) / weeks));
	const shown = $derived(days.slice(-(weeks * 7 - 6 + weekday(today))));
	const shift = $derived(shown.length ? weekday(shown[0].date) : 0);
	const logged = $derived(shown.filter((d) => d.entries > 0 && d.date !== today).map((d) => d.kcal).sort((a, b) => a - b));
	// progi z samych danych (po 20% dni), żeby jeden rekordowy dzień nie zgasił całej mapy
	const cuts = $derived(logged.length ? [0.2, 0.4, 0.6, 0.8].map((q) => logged[Math.floor(q * (logged.length - 1))]) : []);
	const level = (v: number) => cuts.filter((c) => v > c).length;
	const fill = (l: number) => `color-mix(in oklab, var(--kcal) ${STEPS[l]}%, var(--surface))`;
	const months = $derived(
		shown.flatMap((d, i) => (d.date.slice(8) === '01' ? [{ x: Math.floor((i + shift) / 7), name: new Date(`${d.date}T12:00:00Z`).toLocaleDateString('pl-PL', { month: 'short', timeZone: 'UTC' }) }] : []))
	);
	let picked = $state<string | null>(null);
	const day = $derived(shown.find((d) => d.date === picked) ?? null);
	function point(e: PointerEvent) {
		if (e.type === 'pointermove' && e.pointerType !== 'mouse') return;
		const box = (e.currentTarget as Element).getBoundingClientRect();
		const col = Math.floor((e.clientX - box.left - LEFT) / cell);
		const row = Math.floor((e.clientY - box.top - 16) / cell);
		if (col < 0 || row < 0 || row > 6) return;
		picked = shown[col * 7 + row - shift]?.date ?? picked;
	}
	function keys(e: KeyboardEvent) {
		const by = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 }[e.key];
		if (!by) return;
		e.preventDefault();
		const at = shown.findIndex((d) => d.date === picked);
		picked = shown[Math.min(shown.length - 1, Math.max(0, (at < 0 ? shown.length - 1 : at) + by))].date;
	}
</script>

<div class="read">
	<p>{#if day}<b>{dayName(day.date)}</b> {day.entries ? `${num(day.kcal)} kcal` : 'brak wpisów'}{:else}<b>{logged.length}</b> dni z wpisami z ostatnich {shown.length}{/if}</p>
	{#if day}<button type="button" onclick={() => onOpen(day.date)}>Otwórz dzień</button>{/if}
</div>
<div bind:clientWidth={width}>
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<svg {width} height={cell * 7 + 18} tabindex="0" role="slider" aria-label="Kalendarz kalorii" aria-valuemin={0} aria-valuemax={shown.length - 1} aria-valuenow={Math.max(0, shown.findIndex((d) => d.date === picked))} aria-valuetext={day ? `${day.date}: ${day.entries ? `${num(day.kcal)} kcal` : 'brak wpisów'}` : 'nic nie wybrano'} onpointerdown={point} onpointermove={point} onfocus={() => (picked ??= today)} onkeydown={keys}>
		{#each months as mo (mo.x)}<text x={Math.min(width - 20, LEFT + mo.x * cell)} y="10">{mo.name}</text>{/each}
		{#each ['Pn', '', 'Śr', '', 'Pt', '', 'Nd'] as w, i (i)}<text x="0" y={16 + (i + 0.5) * cell} dy=".34em">{w}</text>{/each}
		<g class="glow">
			{#each shown as d, i (d.date)}
				{@const at = i + shift}
				<rect x={LEFT + Math.floor(at / 7) * cell + 1} y={16 + (at % 7) * cell + 1} width={cell - 2} height={cell - 2} rx="2.5" class:none={!d.entries} class:sel={d.date === picked} style:fill={d.entries ? fill(level(d.kcal)) : undefined} />
			{/each}
		</g>
	</svg>
</div>
{#if cuts.length}
	<p class="legend"><span><i class="none"></i>brak wpisów</span><span>do {num(cuts[0])}{#each STEPS as _, l (l)}<i style:background={fill(l)}></i>{/each}ponad {num(cuts[3])} kcal</span></p>
{/if}

<style>
	p { margin: 0; }
	.read { display: flex; align-items: center; justify-content: space-between; min-height: 44px; margin-bottom: 0.6rem; color: var(--text-2); font-size: 0.95rem; }
	b { color: var(--text-1); }
	button { min-height: 44px; }
	svg { display: block; touch-action: manipulation; cursor: pointer; }
	svg, svg:focus-visible { outline: none !important; }
	text { fill: var(--text-3); font-size: 11px; }
	.glow { filter: var(--mark-glow, none); }
	rect.none { fill: none; stroke: var(--border-strong); }
	rect.sel { stroke: var(--text-1); stroke-width: 2; }
	.legend { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0.3rem 1rem; margin-top: 0.7rem; color: var(--text-2); font-size: 0.78rem; }
	.legend span { display: inline-flex; align-items: center; gap: 0.3rem; white-space: nowrap; }
	i { width: 11px; height: 11px; border-radius: 3px; box-sizing: border-box; }
	i.none { border: 1px solid var(--border-strong); }
</style>
