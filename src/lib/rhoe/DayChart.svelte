<script lang="ts">
	import { dayCourse, halfAt, SLOT, usualAt, type UsualCourse } from '../dayCourse';
	import type { FoodLog } from '../types';
	import { clock, useUi } from './msgs';

	/**
	 * Przebieg dnia: kolorowe schody to zjedzona energia od rana, szary pas to zwykłe dni tej osoby,
	 * a kreskowany brzeg schodów to niepewność, która rośnie z każdym szacunkiem.
	 */
	let { entries, usual, target, now }: { entries: FoodLog[]; usual: UsualCourse | null; target: number; now: boolean } = $props();
	const ui = useUi();
	const course = $derived(dayCourse(entries));
	const steps = $derived(course.steps);
	const last = $derived(steps.at(-1)!);
	const time = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.round(m) % 60).padStart(2, '0')}`;

	let width = $state(320);
	const H = 230;
	const TOP = 12;
	const BOTTOM = 22;
	// dziś wykres kończy się teraz: późniejsza płaska linia udawałaby, że już nic nie będzie
	const until = $derived.by(() => {
		if (!now) return 1440;
		const [h, m] = clock().split(':').map(Number);
		return Math.max(h * 60 + m, last.at + 20);
	});
	const from = $derived.by(() => {
		const first = usual ? usual.slots.findIndex((s) => s.hi > 0) * SLOT : 1440;
		return Math.max(0, Math.floor((Math.min(steps[0].at, first) - 45) / 60) * 60);
	});
	const max = $derived(Math.max(target * 1.06, last.kcal + last.error, usual?.slots.at(-1)?.hi ?? 0) * 1.04);
	const x = (m: number) => ((m - from) / (1440 - from)) * width;
	const y = (k: number) => TOP + (1 - k / max) * (H - TOP - BOTTOM);
	const hours = $derived.by(() => {
		const by = 1440 - from > 900 ? 4 : 3;
		return Array.from({ length: 24 }, (_, h) => h).filter((h) => h % by === 0 && h * 60 > from + 20);
	});

	type Value = (s: (typeof steps)[number]) => number;
	/** Schody od lewej do prawej; `back` = ta sama droga wstecz, do zamknięcia pola. */
	const points = (v: Value) => {
		const out: [number, number][] = [[steps[0].at, 0]];
		steps.forEach((s, i) => out.push([s.at, v(s)], [steps[i + 1]?.at ?? until, v(s)]));
		return out;
	};
	const path = (p: [number, number][]) => p.map(([m, k]) => `${x(m).toFixed(1)} ${y(k).toFixed(1)}`).join('L');
	const between = (lo: Value, hi: Value) => `M${path(points(hi))}L${path(points(lo).reverse())}Z`;
	const KEYS = ['protein', 'carbs', 'fat', 'rest'] as const;
	const layers = $derived(
		KEYS.map((key, i) => {
			const lo: Value = (s) => KEYS.slice(0, i).reduce((a, k) => a + s[k], 0);
			return { key, d: between(lo, (s) => lo(s) + s[key]), on: last[key] > 1 };
		}).filter((l) => l.on)
	);
	const band = $derived(usual ? `M${[...usual.slots.map((s, i) => [i * SLOT, s.hi]), ...usual.slots.map((s, i) => [i * SLOT, s.lo]).reverse()].filter(([m]) => m >= from).map(([m, k]) => `${x(m).toFixed(1)} ${y(k).toFixed(1)}`).join('L')}Z` : '');
	const middle = $derived(usual ? `M${usual.slots.map((s, i) => [i * SLOT, s.mid]).filter(([m]) => m >= from).map(([m, k]) => `${x(m).toFixed(1)} ${y(k).toFixed(1)}`).join('L')}` : '');

	let at = $state<number | null>(null);
	const stepAt = (m: number) => steps.findLast((s) => s.at <= m);
	const shown = $derived(at == null ? null : { at, step: stepAt(at), usual: usual ? usualAt(usual, at) : null });
	const half = $derived(halfAt(steps)!);
	const point = (e: PointerEvent) => {
		const box = (e.currentTarget as Element).getBoundingClientRect();
		at = Math.round(Math.min(until, Math.max(from, from + ((e.clientX - box.left) / box.width) * (1440 - from))));
	};
	function keys(e: KeyboardEvent) {
		if (e.key === 'Escape') return (at = null);
		const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
		if (!d) return;
		e.preventDefault();
		// po posiłkach, a nie po minutach
		const list = steps.map((s) => s.at);
		at = at == null ? list[d > 0 ? 0 : list.length - 1] : ((d > 0 ? list.find((m) => m > at!) : list.findLast((m) => m < at!)) ?? at);
	}
	const near = (a: number, b: number) => Math.abs(a - b) < 30;
	const summary = $derived.by(() => {
		const t = ui().t;
		if (now) return usual ? `${t.soFarBy} ${time(until)}: ${ui().num(last.kcal)} kcal, ${t.usuallyBy} ${ui().num(Math.round(usualAt(usual, until) / 10) * 10)}` : `${t.soFarBy} ${time(until)}: ${ui().num(last.kcal)} kcal`;
		if (!usual) return `${t.halfBy} ${time(half)}`;
		return `${t.halfBy} ${time(half)}, ${near(half, usual.half) ? t.asUsual : `${t.usuallyBy} ${time(usual.half)}`}`;
	});
</script>

<figure>
	<figcaption class="rh-label">{ui().t.course}</figcaption>
	<p class="read rh-num" aria-live="polite">
		{#if shown}
			<strong>{time(shown.at)}</strong> {ui().num(shown.step?.kcal ?? 0)} kcal{#if shown.usual != null}<span>, {ui().t.usuallyBy} {ui().num(Math.round(shown.usual / 10) * 10)}</span>{/if}
			<small>{#if shown.step}{shown.step.meals.map((m) => `${m.name} +${ui().num(m.kcal)}`).join(', ')}{:else}{ui().t.beforeFirst}{/if}</small>
		{:else}{summary}<small>{ui().t.touchChart}</small>{/if}
	</p>
	<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
	<div class="plot" bind:clientWidth={width} role="application" tabindex="0" aria-label="{ui().t.course}. {summary}" onpointerdown={point} onpointermove={(e) => (e.pointerType === 'mouse' || e.buttons) && point(e)} onpointerleave={(e) => e.pointerType === 'mouse' && (at = null)} onkeydown={keys}>
		<svg viewBox="0 0 {width} {H}" width="100%" height={H} aria-hidden="true">
			<defs><pattern id="unsure" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line y2="5" /></pattern></defs>
			<line x1="0" x2={width} y1={y(0)} y2={y(0)} class="axis" />
			{#each hours as h (h)}<text x={x(h * 60)} y={H - 6} text-anchor="middle">{h}:00</text>{/each}
			{#each layers as l (l.key)}<path d={l.d} style:fill={l.key === 'rest' ? 'var(--text-3)' : `var(--${l.key})`} class="layer" />{/each}
			{#if usual}<path d={band} class="band" /><path d={middle} class="middle" />{/if}
			<path d={between((s) => Math.max(0, s.kcal - s.error), (s) => s.kcal + s.error)} class="error" />
			<path d="M{path(points((s) => s.kcal))}" class="top" />
			{#if target > 0}
				<line x1="0" x2={width} y1={y(target)} y2={y(target)} class="goal" />
				<text x="0" y={y(target) + 13} class="lit">{ui().t.goal} {ui().num(target)}</text>
			{/if}
			{#if shown}
				<line x1={x(shown.at)} x2={x(shown.at)} y1={TOP} y2={y(0)} class="cursor" />
				{#if shown.step}<circle cx={x(shown.at)} cy={y(shown.step.kcal)} r="5" class="dot" />{/if}
			{/if}
		</svg>
	</div>
	<ul class="legend">
		{#if usual}<li><i class="k-band"></i>{ui().t.usualDays} ({usual.days})</li>{/if}
		<li><i class="k-error"></i>{ui().t.uncertainty}</li>
	</ul>
	{#if !usual}<p class="note">{ui().t.noUsual}</p>{/if}
	{#if course.untimed}<p class="note">{ui().t.untimed}: {course.untimed}</p>{/if}
</figure>

<style>
	figure { margin: 1.4rem 0 0; }
	.read { min-height: 3rem; margin: 0.5rem 0 0.4rem; font-size: 1rem; line-height: 1.35; color: var(--text-1); }
	.read small { display: block; color: var(--text-3); font-size: 0.82rem; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
	.read span { color: var(--text-2); }
	.plot { touch-action: pan-y; cursor: crosshair; }
	svg { display: block; overflow: visible; }
	text { fill: var(--text-3); font: 300 11px var(--course-font, Oxanium, sans-serif); }
	text.lit { fill: var(--text-2); }
	.axis { stroke: var(--grid); }
	.layer { opacity: 0.88; }
	.band { fill: var(--course-ink, #fff); opacity: 0.13; }
	.middle { fill: none; stroke: var(--course-ink, #fff); stroke-width: 1.5; stroke-dasharray: 2 4; opacity: 0.75; }
	.error { fill: url(#unsure); }
	pattern line { stroke: var(--course-ink, #fff); stroke-width: 2.2; opacity: 0.5; }
	.top { fill: none; stroke: var(--course-ink, #fff); stroke-width: 2.2; stroke-linejoin: round; filter: var(--course-glow, drop-shadow(0 0 5px #ff2a3f)); }
	.goal { stroke: var(--text-2); stroke-width: 1; }
	.cursor { stroke: var(--text-1); stroke-width: 1; }
	.dot { fill: var(--course-dot, #ff1a2e); stroke: var(--course-ink, #fff); stroke-width: 1.5; }
	.legend { list-style: none; display: flex; flex-wrap: wrap; gap: 0.2rem 1.2rem; margin: 0.6rem 0 0; padding: 0; color: var(--text-2); font-size: 0.8rem; }
	.legend li { display: flex; align-items: center; gap: 0.45rem; }
	.legend i { width: 18px; height: 10px; }
	.k-band { background: linear-gradient(#fff3 0 0), linear-gradient(90deg, #fffc 3px, transparent 3px 6px) 0 50% / 6px 1.5px repeat-x; }
	.k-error { background: repeating-linear-gradient(135deg, #fff9 0 1.5px, transparent 1.5px 4px); }
	.note { margin: 0.5rem 0 0; color: var(--text-3); font-size: 0.8rem; }
</style>
