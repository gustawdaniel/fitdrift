<script lang="ts">
	/** Treningi miesiąc po miesiącu, przez wszystkie lata. */
	import './chart.css';
	import { num } from '../format';

	let { rows }: { rows: { month: string; name: string; n: number; min: number }[] } = $props();
	const COLORS = ['var(--fat)', 'var(--carbs)', 'var(--protein)'];
	const H = 200;
	const m = { top: 10, right: 4, bottom: 22, left: 28 };
	let width = $state(600);
	const totals = $derived([...rows.reduce((a, r) => a.set(r.name, (a.get(r.name) ?? 0) + r.n), new Map<string, number>())].sort((a, b) => b[1] - a[1]));
	const names = $derived(totals.slice(0, 3).map(([n]) => n));
	const months = $derived.by(() => {
		const all = rows.map((r) => r.month).sort();
		const out: string[] = [];
		for (let [y, k] = all[0].split('-').map(Number); ; k === 12 ? ((y += 1), (k = 1)) : (k += 1)) {
			const key = `${y}-${String(k).padStart(2, '0')}`;
			out.push(key);
			if (key >= all[all.length - 1]) return out;
		}
	});
	const cols = $derived(
		months.map((month) => {
			const own = rows.filter((r) => r.month === month);
			const parts = [...names.map((n) => own.filter((r) => r.name === n)), own.filter((r) => !names.includes(r.name))].map((l) => l.reduce((s, r) => s + r.n, 0));
			return { month, parts, n: parts.reduce((a, b) => a + b, 0), min: own.reduce((s, r) => s + r.min, 0), own };
		})
	);
	const top = $derived(Math.ceil(Math.max(...cols.map((c) => c.n)) / 5) * 5);
	const slot = $derived((width - m.left - m.right) / cols.length);
	const y = $derived((v: number) => H - m.bottom - (v / top) * (H - m.top - m.bottom));
	const sum = $derived(rows.reduce((s, r) => s + r.n, 0));
	const hours = $derived(rows.reduce((s, r) => s + r.min, 0) / 60);
	let at = $state<number | null>(null);
	const one = $derived(at == null ? null : (cols[at] ?? null));
	const label = (k: string) => new Date(`${k}-15T12:00:00Z`).toLocaleDateString('pl-PL', { month: 'long', year: 'numeric', timeZone: 'UTC' });
	function point(e: PointerEvent) {
		const box = (e.currentTarget as Element).getBoundingClientRect();
		at = Math.min(cols.length - 1, Math.max(0, Math.floor((e.clientX - box.left - m.left) / slot)));
	}
</script>

<div class="fit">
	<p class="what">{#if one}<b>{label(one.month)}: {one.n} {one.n === 1 ? 'trening' : 'treningów'}</b>{#if one.n}, {num(one.min / 60, 1)} h{/if}<br />{one.own.map((r) => `${r.name} ×${r.n}`).join(', ')}{:else}<b>{num(sum)} treningów, {num(hours)} h</b><br />od: {label(months[0])}{/if}</p>
	<div bind:clientWidth={width}>
		<svg height={H} role="img" aria-label="Liczba treningów w miesiącach" onpointermove={point} onpointerdown={point} onpointerleave={() => (at = null)}>
			{#each [0, top / 2, top] as t (t)}<line class="grid" x1={m.left} x2={width - m.right} y1={y(t)} y2={y(t)} /><text x={m.left - 6} y={y(t)} dy=".32em" text-anchor="end">{num(t, 1)}</text>{/each}
			{#each cols as c, i (c.month)}
				{#if at === i}<rect x={m.left + i * slot} width={slot} y={m.top} height={H - m.top - m.bottom} fill="var(--track)" />{/if}
				{#each c.parts as n, k (k)}{#if n}{@const under = c.parts.slice(0, k).reduce((a, b) => a + b, 0)}<rect x={m.left + i * slot + slot * 0.14} width={Math.max(1.5, slot * 0.72)} y={y(under + n)} height={Math.max(1, y(under) - y(under + n) - 1)} rx="1" style:fill={COLORS[k] ?? 'var(--text-3)'} />{/if}{/each}
				{#if c.month.endsWith('-01')}<text x={m.left + i * slot} y={H - 5}>{c.month.slice(0, 4)}</text>{/if}
			{/each}
		</svg>
	</div>
	<p class="legend">{#each names as n, k (n)}<span><i style:background={COLORS[k]}></i>{n.toLowerCase()} ({totals[k][1]})</span>{/each}{#if totals.length > 3}<span><i style:background="var(--text-3)"></i>pozostałe</span>{/if}</p>
</div>
