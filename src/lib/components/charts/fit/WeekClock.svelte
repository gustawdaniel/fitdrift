<script lang="ts">
	/** Siedem pierścieni = dni tygodnia, 24 wycinki = godziny. Im jaśniej, tym więcej kroków. Południe na górze, jak w zegarze posiłków. */
	import './chart.css';
	import { dial, num, sector } from '../format';

	let { week }: { week: { days: number; hours: number[] }[] } = $props();
	const NAMES = ['poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota', 'niedziela'];
	const IN = 46;
	const STEP = 13.5;
	const RIM = IN + 7 * STEP;
	const V = RIM + 18;
	const top = $derived(Math.max(1, ...week.flatMap((w) => w.hours)));
	const total = $derived(week.map((w) => w.hours.reduce((a, b) => a + b, 0)));
	let at = $state<{ w: number; h: number } | null>(null);
	const peak = $derived.by(() => {
		let p = { w: 0, h: 0 };
		week.forEach((d, w) => d.hours.forEach((v, h) => v > week[p.w].hours[p.h] && (p = { w, h })));
		return p;
	});
	const show = $derived(at ?? peak);
	function point(e: PointerEvent) {
		const box = (e.currentTarget as Element).getBoundingClientRect();
		const k = (V * 2) / box.width;
		const [px, py] = [(e.clientX - box.left) * k - V, (e.clientY - box.top) * k - V];
		const w = Math.floor((Math.hypot(px, py) - IN) / STEP);
		const part = (Math.atan2(-px, py) / (2 * Math.PI) + 1) % 1;
		at = w >= 0 && w < 7 ? { w, h: Math.floor(part * 24) % 24 } : null;
	}
</script>

<div class="fit">
	<p class="what">{#if !at}Najbardziej ruchliwa pora:{' '}{/if}<b>{NAMES[show.w]}, {show.h}:00–{show.h + 1}:00</b><br />średnio {num(week[show.w].hours[show.h])} kroków w tej godzinie, {num(total[show.w])} w cały dzień</p>
	<div class="dial">
		<svg viewBox="{-V} {-V} {V * 2} {V * 2}" role="img" aria-label="Kroki według godziny i dnia tygodnia" onpointermove={point} onpointerdown={point} onpointerleave={() => (at = null)}>
			{#each week as d, w (w)}
				{#each d.hours as v, h (h)}
					<path d={sector((h + 0.03) / 24, (h + 0.97) / 24, IN + w * STEP + 0.7, IN + (w + 1) * STEP - 0.7)} style:fill="color-mix(in oklab, var(--carbs) {Math.round(Math.sqrt(v / top) * 100)}%, var(--track))" stroke={show.w === w && show.h === h ? 'var(--text-1)' : 'none'} stroke-width="1.5" />
				{/each}
			{/each}
			{#each [0, 3, 6, 9, 12, 15, 18, 21] as h (h)}
				{@const p = dial(h / 24, RIM + 9)}
				<text class:strong={h % 6 === 0} x={p[0]} y={p[1]} dy=".34em" text-anchor="middle">{h}</text>
			{/each}
			<text class="strong" text-anchor="middle" y="-3">24 h</text><text text-anchor="middle" y="11">× 7 dni</text>
		</svg>
	</div>
	<p class="legend"><span>mniej</span><span class="ramp"></span><span>więcej kroków</span></p>
	<p class="note">Środkowy pierścień to poniedziałek, zewnętrzny to niedziela. Południe jest na górze.</p>
</div>

<style>
	.dial { max-width: 440px; margin: 0 auto; }
	.legend { justify-content: center; }
	.ramp { width: 90px; height: 9px; border-radius: 3px; background: linear-gradient(90deg, var(--track), var(--carbs)); }
</style>
