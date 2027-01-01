<script lang="ts">
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import { mondayOf, shiftDate } from '../week';
	import { useUi } from './msgs';
	import Sheet from './Sheet.svelte';

	/** Kalendarz do wyboru tygodnia: cały wiersz to jeden przycisk, kropka = dzień z wpisami. */
	let { monday, today, logged, onPick, onClose }: { monday: string; today: string; logged: string[]; onPick: (monday: string) => void; onClose: () => void } = $props();
	const ui = useUi();
	const has = $derived(new Set(logged));
	const locale = $derived(ui().lang === 'en' ? 'en-GB' : 'pl-PL');
	// niedziela rozstrzyga, który miesiąc pokazać na początku, ale nie późniejszy niż bieżący
	// svelte-ignore state_referenced_locally
	let month = $state([shiftDate(monday, 6), today].sort()[0].slice(0, 7));
	const first = $derived((logged[0] ?? today).slice(0, 7));
	const step = (n: number) => {
		const [y, m] = month.split('-').map(Number);
		month = new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
	};
	// zawsze sześć wierszy, żeby okienko nie zmieniało wysokości między miesiącami
	const weeks = $derived(Array.from({ length: 6 }, (_, i) => shiftDate(mondayOf(`${month}-01`), i * 7)));
	const daysOf = (w: string) => Array.from({ length: 7 }, (_, i) => shiftDate(w, i));
	const name = $derived(new Date(`${month}-15T12:00:00`).toLocaleDateString(locale, { month: 'long', year: 'numeric' }));
	const letters = $derived(daysOf('2026-12-28').map((d) => new Date(`${d}T12:00:00`).toLocaleDateString(locale, { weekday: 'short' }).replace('.', '')));
</script>

<Sheet title={ui().t.pickWeek} {onClose} centered>
	<div class="rh-row month">
		<button class="rh-btn bare square" onclick={() => step(-1)} disabled={month <= first} aria-label={ui().t.prevMonth}><ChevronLeft size={20} /></button>
		<p aria-live="polite">{name}</p>
		<button class="rh-btn bare square" onclick={() => step(1)} disabled={month >= today.slice(0, 7)} aria-label={ui().t.nextMonth}><ChevronRight size={20} /></button>
	</div>
	<div class="week names" aria-hidden="true">{#each letters as l (l)}<span>{l}</span>{/each}</div>
	{#each weeks as w (w)}
		<button class="week rh-num" class:on={w === monday} disabled={w > today} aria-current={w === monday ? 'date' : undefined} aria-label={ui().range(w, shiftDate(w, 6))} onclick={() => onPick(w)}>
			{#each daysOf(w) as d (d)}<span class:out={d.slice(0, 7) !== month} class:now={d === today} class:future={d > today}>{Number(d.slice(8))}<i class:has={has.has(d)}></i></span>{/each}
		</button>
	{/each}
	{#if monday !== mondayOf(today)}<button class="rh-btn current" onclick={() => onPick(mondayOf(today))}>{ui().t.thisWeek}</button>{/if}
</Sheet>

<style>
	.month { justify-content: space-between; }
	.month p { margin: 0; font-size: 1.05rem; }
	.month p::first-letter { text-transform: uppercase; }
	.week { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); align-items: center; width: 100%; min-height: 48px; margin: 0 0 4px; padding: 0; border: 0; border-radius: 0; background: var(--face); color: var(--text-1); font: 300 1rem var(--ui); cursor: pointer; }
	.names { min-height: 30px; background: none; color: var(--text-3); font-size: 0.78rem; cursor: default; text-align: center; }
	.week span { display: flex; flex-direction: column; align-items: center; gap: 4px; }
	.week i { width: 5px; height: 5px; border-radius: 50%; }
	.week i.has { background: var(--kcal); }
	.out { opacity: 0.45; }
	.future { opacity: 0.3; }
	.now { font-weight: 500; text-decoration: underline; text-underline-offset: 4px; }
	.week.on { background: #d10f2457; box-shadow: inset 3px 0 0 #ff1a2e; }
	.week:disabled { opacity: 0.4; cursor: default; }
	.current { width: 100%; margin-top: 0.7rem; }
</style>
