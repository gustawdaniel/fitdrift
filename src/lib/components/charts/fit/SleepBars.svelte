<script lang="ts">
	/** Noce jako wiszące słupki: góra = zaśnięcie, dół = pobudka. */
	import './chart.css';
	import type { Night } from '../../../server/activityStory';
	import { clockTime, dayName } from '../format';

	let { nights }: { nights: Night[] } = $props();
	const H = 270;
	const m = { top: 8, right: 4, bottom: 22, left: 40 };
	let width = $state(600);
	const mid = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
	const typical = $derived({ from: mid(nights.map((n) => n.from)), to: mid(nights.map((n) => n.to)), asleep: mid(nights.map((n) => n.asleep)) });
	const lo = $derived(Math.floor(Math.min(...nights.map((n) => n.from)) / 120) * 120);
	const hi = $derived(Math.ceil(Math.max(...nights.map((n) => n.to)) / 120) * 120);
	const slot = $derived((width - m.left - m.right) / nights.length);
	const y = $derived((v: number) => m.top + ((v - lo) / (hi - lo)) * (H - m.top - m.bottom));
	const clock = (v: number) => clockTime((v + 1440) % 1440);
	const long = (min: number) => `${Math.floor(min / 60)} h ${Math.round(min % 60)} min`;
	let at = $state<number | null>(null);
	const one = $derived(at == null ? null : (nights[at] ?? null));
	function point(e: PointerEvent) {
		const box = (e.currentTarget as Element).getBoundingClientRect();
		at = Math.min(nights.length - 1, Math.max(0, Math.floor((e.clientX - box.left - m.left) / slot)));
	}
</script>

<div class="fit">
	<p class="what">{#if one}<b>Noc do {dayName(one.date)} {one.date.slice(0, 4)}</b><br />{clock(one.from)}–{clock(one.to)}, {long(one.asleep)} snu{:else}<b>Typowa noc: {clock(typical.from)}–{clock(typical.to)}</b><br />{long(typical.asleep)} snu (mediana z {nights.length} nocy){/if}</p>
	<div bind:clientWidth={width}>
		<svg height={H} role="img" aria-label="Godziny snu w {nights.length} nocach" onpointermove={point} onpointerdown={point} onpointerleave={() => (at = null)}>
			{#each Array.from({ length: (hi - lo) / 120 + 1 }, (_, i) => lo + i * 120) as t (t)}<line class="grid" x1={m.left} x2={width - m.right} y1={y(t)} y2={y(t)} /><text x={m.left - 6} y={y(t)} dy=".32em" text-anchor="end">{clock(t)}</text>{/each}
			<rect x={m.left} width={width - m.left - m.right} y={y(typical.from)} height={y(typical.to) - y(typical.from)} fill="var(--protein)" opacity="0.1" />
			{#each nights as n, i (n.date)}<rect x={m.left + i * slot + slot * 0.12} width={Math.max(1, Math.min(14, slot * 0.76))} y={y(n.from)} height={Math.max(2, y(n.to) - y(n.from))} rx={Math.min(4, slot * 0.35)} fill="var(--protein)" opacity={at == null || at === i ? 1 : 0.4} />{/each}
			<text x={m.left} y={H - 5}>{dayName(nights[0].date)} {nights[0].date.slice(0, 4)}</text>
			<text x={width - m.right} y={H - 5} text-anchor="end">{dayName(nights[nights.length - 1].date)} {nights[nights.length - 1].date.slice(0, 4)}</text>
		</svg>
	</div>
	<p class="note">Słupki to kolejne zapisane noce, bez przerw na noce bez danych, zawsze w czasie warszawskim (także z podróży). Jasne tło pokazuje typowe godziny snu.</p>
</div>
