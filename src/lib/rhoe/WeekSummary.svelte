<script lang="ts">
	import type { weekSummary } from '../week';
	import { useUi } from './msgs';
	import Tiles from './Tiles.svelte';

	/** Kafelki tygodnia: dni w celu i średnia. */
	let { summary }: { summary: NonNullable<ReturnType<typeof weekSummary>> } = $props();
	const ui = useUi();
	const count = (ok: number | null) => (ok == null || !summary.of ? { value: '–' } : { value: String(ok), of: String(summary.of) });
	const tiles = $derived([
		...summary.metrics.map((m) => ({ key: m.key, ...count(m.ok), sub: `${ui().num(m.avg)} ${m.key === 'kcal' ? 'kcal' : 'g'}` })),
		{ key: 'all' as const, ...count(summary.all), sub: ui().t.allGoals }
	]);
</script>

<Tiles {tiles} label={ui().t.weekGoals} note={summary.of ? ui().t.weekNote : ui().t.weekNoteToday} />
