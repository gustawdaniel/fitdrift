<script lang="ts">
	/** Wszystkie dni od początku: rok to jeden blok, kolumna to tydzień. */
	import './chart.css';
	import { dayName, num } from '../format';

	let { days }: { days: { date: string; steps: number }[] } = $props();
	const LEFT = 36;
	const GAP = 12;
	let width = $state(600);
	const cell = $derived((width - LEFT) / 54);
	const LEVELS = [0, 2500, 5000, 7500, 10000, 15000];
	const level = (n: number) => LEVELS.findLastIndex((l) => n >= l);
	const shade = (l: number) => l > 4 ? 'color-mix(in oklab, var(--carbs) 55%, var(--text-1))' : `color-mix(in oklab, var(--carbs) ${16 + l * 21}%, var(--track))`;
	const years = $derived([...new Set(days.map((d) => Number(d.date.slice(0, 4))))].sort((a, b) => b - a));
	const block = $derived(cell * 7 + GAP);
	const place = $derived((date: string) => {
		const y = Number(date.slice(0, 4));
		const jan = Date.UTC(y, 0, 1);
		const lead = (new Date(jan).getUTCDay() + 6) % 7;
		const n = Math.round((Date.parse(`${date}T00:00:00Z`) - jan) / 864e5) + lead;
		return { x: LEFT + Math.floor(n / 7) * cell, y: years.indexOf(y) * block + (n % 7) * cell };
	});
	const spots = $derived(days.map((d) => ({ ...d, ...place(d.date) })));
	const sums = $derived(new Map(years.map((y) => {
		const own = days.filter((d) => d.date.startsWith(String(y)));
		return [y, { n: own.length, avg: own.reduce((s, d) => s + d.steps, 0) / own.length }];
	})));
	const best = $derived(days.reduce((a, d) => (d.steps > a.steps ? d : a), days[0]));
	let at = $state<(typeof spots)[number] | null>(null);
	const one = $derived(at ?? best);
	function point(e: PointerEvent) {
		const box = (e.currentTarget as Element).getBoundingClientRect();
		const [px, py] = [e.clientX - box.left, e.clientY - box.top];
		at = spots.find((s) => px >= s.x && px < s.x + cell && py >= s.y && py < s.y + cell) ?? null;
	}
</script>

<div class="fit">
	<p class="what">{#if !at}Rekord:{' '}{/if}<b>{dayName(one.date)} {one.date.slice(0, 4)}</b>, {num(one.steps)} kroków<br />rok {one.date.slice(0, 4)}: średnio {num(sums.get(Number(one.date.slice(0, 4)))?.avg)} dziennie, {sums.get(Number(one.date.slice(0, 4)))?.n} dni z danymi</p>
	<div bind:clientWidth={width}>
		<svg height={years.length * block} role="img" aria-label="Kalendarz kroków od {years.at(-1)} roku" onpointermove={point} onpointerdown={point} onpointerleave={() => (at = null)}>
			{#each years as y, i (y)}<text class="strong" x="0" y={i * block + cell * 3.5} dy=".34em">{y}</text>{/each}
			{#each spots as s (s.date)}<rect x={s.x} y={s.y} width={cell - 1.3} height={cell - 1.3} rx="2" style:fill={shade(level(s.steps))} stroke={one.date === s.date ? 'var(--text-1)' : 'none'} stroke-width="1.5" />{/each}
		</svg>
	</div>
	<p class="legend">{#each LEVELS as l, i (l)}<span><i style:background={shade(i)}></i>{i === 0 ? `do ${num(LEVELS[1])}` : `${num(l)}+`}</span>{/each}</p>
	<p class="note">Puste miejsca to dni bez danych w Google Fit.</p>
</div>
