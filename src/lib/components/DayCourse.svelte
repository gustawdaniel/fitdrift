<script lang="ts">
	/** „Jak narastał dzień” w motywach klasycznych: ten sam wykres co w Rhoe, w kolorach i kroju reszty strony. */
	import type { UsualCourse } from '../dayCourse';
	import DayChart from '../rhoe/DayChart.svelte';
	import { makeUi, provideUi } from '../rhoe/msgs';
	import type { FoodLog } from '../types';

	let { entries, usual, target, now }: { entries: FoodLog[]; usual: UsualCourse | null; target: number; now: boolean } = $props();
	// poza Rhoe interfejs jest tylko po polsku
	const ui = makeUi('pl');
	provideUi(() => ui);
</script>

<section class="card course"><DayChart {entries} {usual} {target} {now} /></section>

<style>
	.course { --course-glow: none; --course-dot: var(--neutral); --course-font: system-ui, -apple-system, 'Segoe UI', sans-serif; --course-ink: var(--text-1); }
	.course :global(figure) { margin: 0; }
	.course :global(figcaption) { color: var(--text-1); font-size: 1rem; font-weight: 650; letter-spacing: normal; text-transform: none; }
</style>
