<script lang="ts">
	/** Każdy dzień to jeden pasek od północy do północy: sen, chodzenie, ruch, jazda i posiłki. */
	import './chart.css';
	import type { TapeDay, TapeKind } from '../../../server/activityStory';
	import { clockTime, dayName, num } from '../format';

	let { days }: { days: TapeDay[] } = $props();
	const KINDS: { key: TapeKind; label: string; color: string }[] = [
		{ key: 'sleep', label: 'sen', color: 'var(--protein)' },
		{ key: 'walk', label: 'chodzenie', color: 'var(--carbs)' },
		{ key: 'sport', label: 'trening, bieg, rower', color: 'var(--fat)' },
		{ key: 'vehicle', label: 'w pojeździe', color: 'var(--text-3)' }
	];
	const color = Object.fromEntries(KINDS.map((k) => [k.key, k.color]));
	const used = $derived(KINDS.filter((k) => days.some((d) => d.spans.some((s) => s.kind === k.key))));
	const LEFT = 44;
	const TOP = 18;
	let width = $state(600);
	const row = $derived(days.length > 45 ? 9 : 13);
	const H = $derived(TOP + days.length * row + 4);
	const x = $derived((min: number) => LEFT + (min / 1440) * (width - LEFT - 4));
	let at = $state<{ i: number; min: number } | null>(null);
	const day = $derived(at ? days[at.i] : null);
	const near = $derived.by(() => {
		if (!at || !day) return null;
		const m = at.min;
		const meal = day.meals.find((e) => Math.abs(e.at - m) <= 12);
		if (meal) return `${clockTime(meal.at)} ${meal.name}, ${num(meal.kcal)} kcal`;
		const s = day.spans.find((e) => m >= e.from - 4 && m <= e.to + 4);
		return s ? `${clockTime(s.from)}–${clockTime(s.to)} ${s.name}` : clockTime(m);
	});
	function point(e: PointerEvent) {
		const box = (e.currentTarget as Element).getBoundingClientRect();
		const i = Math.floor((e.clientY - box.top - TOP) / row);
		const min = ((e.clientX - box.left - LEFT) / (width - LEFT - 4)) * 1440;
		at = i >= 0 && i < days.length ? { i, min: Math.min(1439, Math.max(0, min)) } : null;
	}
</script>

<div class="fit">
	<p class="what">{#if day}<b>{dayName(day.date)}</b> · {num(day.steps)} kroków<br />{near}{:else}Wskaż miejsce na pasku, żeby zobaczyć, co się wtedy działo.{/if}</p>
	<div bind:clientWidth={width}>
		<svg height={H} role="img" aria-label="Taśma doby z {days.length} dni" onpointermove={point} onpointerdown={point} onpointerleave={() => (at = null)}>
			{#each [0, 6, 12, 18, 24] as h (h)}
				<line class="grid" x1={x(h * 60)} x2={x(h * 60)} y1={TOP - 4} y2={H} />
				<text x={x(h * 60)} y="10" text-anchor={h === 24 ? 'end' : h ? 'middle' : 'start'}>{h}:00</text>
			{/each}
			{#each days as d, i (d.date)}
				{@const y = TOP + i * row}
				{#if at?.i === i}<rect x={LEFT} {y} width={width - LEFT - 4} height={row - 1} fill="var(--track)" />{/if}
				{#if i % (row < 10 ? 7 : 5) === 0}<text x="0" y={y + row - 1}>{d.date.slice(8)}.{d.date.slice(5, 7)}</text>{/if}
				{#each d.spans as s, k (k)}<rect x={x(s.from)} y={y + 1} width={Math.max(1.2, x(s.to) - x(s.from))} height={row - 3} rx="1.5" style:fill={color[s.kind]} opacity={s.kind === 'vehicle' ? 0.6 : 1} />{/each}
				{#each d.meals as m, k (k)}<circle cx={x(m.at)} cy={y + row / 2} r={Math.min(row / 2, 1.5 + Math.sqrt(m.kcal) / 14)} fill="var(--text-1)" stroke="var(--surface)" />{/each}
			{/each}
			{#if at}<line class="cursor" x1={x(at.min)} x2={x(at.min)} y1={TOP} y2={H} opacity="0.5" />{/if}
		</svg>
	</div>
	<p class="legend">{#each used as k (k.key)}<span><i style:background={k.color}></i>{k.label}</span>{/each}<span><i style:background="var(--text-1)" style:border-radius="50%"></i>posiłek (większy = więcej kcal)</span></p>
</div>
