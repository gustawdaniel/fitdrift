<script lang="ts">
	/** Wyścig dnia: ile kroków masz zwykle o danej godzinie i gdzie jest dzisiaj. */
	import './chart.css';
	import { dayName, num } from '../format';

	let { race, now }: { race: { days: number; bands: number[][]; best: { date: string; line: number[] } | null; today: number[] | null }; now: number } = $props();
	const H = 250;
	const m = { top: 12, right: 8, bottom: 22, left: 44 };
	let width = $state(600);
	const top = $derived(Math.ceil(Math.max(1000, race.best?.line[24] ?? 0, race.today?.[24] ?? 0) / 5000) * 5000);
	const x = $derived((h: number) => m.left + (h / 24) * (width - m.left - m.right));
	const y = $derived((v: number) => H - m.bottom - (v / top) * (H - m.top - m.bottom));
	const line = $derived((vals: number[]) => vals.map((v, h) => `${h ? 'L' : 'M'}${x(h)},${y(v)}`).join(''));
	const band = $derived((lo: number, hi: number) => `${line(race.bands.map((b) => b[hi]))}${race.bands.map((b, h) => `L${x(h)},${y(b[lo])}`).reverse().join('')}Z`);
	// dzisiejszą linię kończymy na bieżącej godzinie
	const live = $derived(race.today?.slice(0, now + 2) ?? null);
	let at = $state<number | null>(null);
	const h = $derived(at ?? now);
	function point(e: PointerEvent) {
		const box = (e.currentTarget as Element).getBoundingClientRect();
		at = Math.min(24, Math.max(0, Math.round(((e.clientX - box.left - m.left) / (width - m.left - m.right)) * 24)));
	}
</script>

<div class="fit">
	<p class="what"><b>Do {h}:00</b> masz zwykle {num(race.bands[h][2])} kroków (połowa dni: {num(race.bands[h][1])}–{num(race.bands[h][3])})<br />{#if live && live[h] != null}dziś: <b>{num(live[h])}</b>{:else if race.best}rekordowego dnia: {num(race.best.line[h])}{/if}</p>
	<div bind:clientWidth={width}>
		<svg height={H} role="img" aria-label="Kroki narastająco w ciągu doby" onpointermove={point} onpointerdown={point} onpointerleave={() => (at = null)}>
			{#each Array.from({ length: top / 5000 + 1 }, (_, i) => i * 5000) as t (t)}
				<line class="grid" x1={m.left} x2={width - m.right} y1={y(t)} y2={y(t)} /><text x={m.left - 6} y={y(t)} dy=".32em" text-anchor="end">{num(t)}</text>
			{/each}
			{#each [0, 6, 12, 18, 24] as t (t)}<text x={x(t)} y={H - 5} text-anchor={t === 24 ? 'end' : 'middle'}>{t}:00</text>{/each}
			<path d={band(0, 4)} fill="var(--carbs)" opacity="0.14" />
			<path d={band(1, 3)} fill="var(--carbs)" opacity="0.26" />
			<path d={line(race.bands.map((b) => b[2]))} fill="none" stroke="var(--carbs)" stroke-width="2" />
			{#if race.best}<path d={line(race.best.line)} fill="none" stroke="var(--text-3)" stroke-width="1.5" />{/if}
			{#if live}<path d={line(live)} fill="none" stroke="var(--fat)" stroke-width="3" stroke-linecap="round" />{/if}
			<line class="cursor" x1={x(h)} x2={x(h)} y1={m.top} y2={H - m.bottom} opacity="0.5" />
			<circle cx={x(h)} cy={y(race.bands[h][2])} r="4.5" fill="var(--carbs)" stroke="var(--surface)" stroke-width="2" />
		</svg>
	</div>
	<p class="legend">{#if live}<span><i style:background="var(--fat)"></i>dziś</span>{/if}<span><i style:background="var(--carbs)"></i>typowy dzień</span>{#if race.best}<span><i style:background="var(--text-3)"></i>rekord: {dayName(race.best.date)} {race.best.date.slice(0, 4)}, {num(race.best.line[24])}</span>{/if}</p>
	<p class="note">Ciemniejsze pasmo to środkowa połowa z {race.days} dni, jaśniejsze obejmuje 80% dni.</p>
</div>
