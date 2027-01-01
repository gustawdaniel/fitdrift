<script lang="ts">
	/** Wzorce „dzień tygodnia × pora dnia”: wnioski z serwera, mapa średnich kcal i średnie całych dni. */
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import { DAY_PARTS, WEEKDAYS, type DayPart, type WeekdayPatterns } from '../patterns';

	/** `more`: nagłówek, pod którym chowa się długi opis metody; bez niego opis jest widoczny od razu. */
	let { patterns, more }: { patterns: WeekdayPatterns; more?: string } = $props();

	/** Skróty nagłówków na wąskim ekranie (pełna nazwa zostaje dla czytników ekranu). */
	const SHORT: Record<DayPart, string> = {
		night: 'Noc',
		morning: 'Rano',
		midday: 'Poł.',
		afternoon: 'Pop.',
		evening: 'Wiecz.'
	};
	/** Ile procent --kcal na tle --surface-2 w kolejnych stopniach; ostatni ma ciemny tekst (kontrast ≥ 4,5:1 w obu motywach). */
	const STEPS = [14, 28, 44, 60, 100] as const;
	const MONTHS = ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia'];

	const fmt = (n: number) => Math.round(n).toLocaleString('pl-PL');
	/** „YYYY-MM-DD” → „3 marca 2026” bez obiektu Date (żadnych przesunięć strefy). */
	function plDate(iso: string): string {
		const [y, m, d] = iso.split('-').map(Number);
		if (!y || !m || !d || m > 12) return iso;
		return `${d} ${MONTHS[m - 1]} ${y}`;
	}
	/** „1 dzień” / „N dni” (mianownik i biernik). */
	const days = (n: number) => `${n} ${n === 1 ? 'dzień' : 'dni'}`;
	/** „z 1 dnia” / „z N dni” (dopełniacz). */
	const fromDays = (n: number) => `z ${n} ${n === 1 ? 'dnia' : 'dni'}`;

	const tod = $derived(patterns.time_of_day);
	const hasMap = $derived(tod.days > 0);
	const hasPartConclusion = $derived(patterns.conclusions.some((c) => c.kind === 'weekday_part'));
	const cellAt = $derived.by(() => {
		const map = new Map<string, WeekdayPatterns['time_of_day']['cells'][number]>();
		for (const c of tod.cells) map.set(`${c.weekday}:${c.part}`, c);
		return (w: number, p: DayPart) => map.get(`${w}:${p}`);
	});
	const dayAt = $derived.by(() => {
		const map = new Map(patterns.weekdays.map((d) => [d.weekday, d]));
		return (w: number) => map.get(w);
	});
	const max = $derived(Math.max(0, ...tod.cells.map((c) => c.average_kcal ?? 0)));
	/** 0 = nic nie jedzono, 1..5 = stopnie skali liniowej do maksimum mapy. */
	function level(v: number): number {
		if (v <= 0 || max <= 0) return 0;
		return Math.min(STEPS.length, Math.max(1, Math.ceil((v / max) * STEPS.length)));
	}
	const stepBg = (lvl: number) =>
		lvl === 0 ? 'var(--surface-2)' : `color-mix(in srgb, var(--kcal) ${STEPS[lvl - 1]}%, var(--surface-2))`;
	const legendSteps = $derived(STEPS.map((_, i) => ({ lvl: i + 1, upTo: (max * (i + 1)) / STEPS.length })));

	type Sel = { weekday: number; part: DayPart | null };
	let sel = $state<Sel | null>(null);
	const isSel = (w: number, p: DayPart | null) => sel != null && sel.weekday === w && sel.part === p;
	const toggle = (w: number, p: DayPart | null) => (sel = isSel(w, p) ? null : { weekday: w, part: p });

	function describe(v: number | null, n: number, enough: boolean): string {
		if (v == null) return 'brak danych: żadnego takiego dnia z wpisami';
		const base = v === 0 ? '0 kcal, nic nie jedzono o tej porze' : `średnio ${fmt(v)} kcal`;
		return `${base}, ${fromDays(n)}${enough ? '' : ' (za mało dni na wniosek)'}`;
	}
	const detail = $derived.by(() => {
		if (!sel) return null;
		const wd = WEEKDAYS[sel.weekday].label;
		if (sel.part == null) {
			const d = dayAt(sel.weekday);
			return `${wd}, cały dzień: ${d ? describe(d.average_kcal, d.days, d.enough_data) : 'brak danych'}`;
		}
		const part = DAY_PARTS.find((p) => p.key === sel!.part)!;
		const c = cellAt(sel.weekday, sel.part);
		return `${wd}, ${part.label.toLowerCase()} (${part.hours}): ${c ? describe(c.average_kcal, c.days, c.enough_data) : 'brak danych'}`;
	});
</script>

<div class="wh">
	{#if !patterns.enough_data}
		{@const most = Math.max(0, ...patterns.weekdays.map((w) => w.days))}
		<p class="state">
			Za mało danych na wnioski. Dni z wpisami: {patterns.logged_days} (potrzeba co najmniej
			{patterns.thresholds.min_logged_days}), a najwięcej dni jednego dnia tygodnia to {most} (potrzeba co
			najmniej {patterns.thresholds.min_days_per_weekday}).
		</p>
	{:else}
		{#if patterns.conclusions.length}
			<ul class="concl">
				{#each patterns.conclusions as c, i (i)}
					<li>
						<span class="ic" aria-hidden="true">
							{#if c.diff_kcal >= 0}<ArrowUp size={16} />{:else}<ArrowDown size={16} />{/if}
						</span>
						<span>{c.text} <span class="n">{fromDays(c.days)}</span></span>
					</li>
				{/each}
			</ul>
		{:else}
			<p class="state">
				{tod.enough_data
					? `Brak wyraźnych wzorców: żaden dzień tygodnia z co najmniej ${patterns.thresholds.min_days_per_weekday} dniami ani pora dnia nie odbiega wyraźnie od średniej.`
					: `Żaden dzień tygodnia z co najmniej ${patterns.thresholds.min_days_per_weekday} dniami nie odbiega wyraźnie od średniej.`}
			</p>
		{/if}
		{#if hasMap && !tod.enough_data}
			<p class="state">
				Pór dnia jeszcze nie oceniamy: dni z godzinami {tod.days}, potrzeba co najmniej
				{patterns.thresholds.min_logged_days} (i co najmniej {patterns.thresholds.min_days_per_weekday} dni
				danego dnia tygodnia).
			</p>
		{:else if tod.enough_data && patterns.conclusions.length > 0 && !hasPartConclusion}
			<p class="state">Pory dnia: żadna pora nie odbiega wyraźnie od średniej.</p>
		{/if}
	{/if}

	{#if !hasMap}
		<p class="state">
			Brak dni z zapisanymi godzinami posiłków, więc mapy pór dnia jeszcze nie ma. Poniżej średnie całych dni.
		</p>
	{/if}

	<table class:nomap={!hasMap}>
		<caption class="sr">
			{hasMap ? 'Średnie kcal według dnia tygodnia i pory dnia oraz dla całego dnia' : 'Średnie kcal według dnia tygodnia'}
		</caption>
		<thead>
			<tr>
				<td class="corner"></td>
				{#if hasMap}
					{#each DAY_PARTS as p (p.key)}
						<th scope="col">
							<span class="full">{p.label}</span><span class="short" aria-hidden="true">{SHORT[p.key]}</span>
							<span class="hrs">{p.hours}</span>
						</th>
					{/each}
				{/if}
				<th scope="col" class="day">Cały dzień</th>
			</tr>
		</thead>
		<tbody>
			{#each WEEKDAYS as wd, w (wd.short)}
				{@const d = dayAt(w)}
				<tr>
					<th scope="row" class="wd"><abbr title={wd.label}>{wd.short}</abbr><span class="sr">{wd.label}</span></th>
					{#if hasMap}
						{#each DAY_PARTS as p (p.key)}
							{@const c = cellAt(w, p.key)}
							{@const v = c?.average_kcal ?? null}
							{@const lvl = v == null ? -1 : level(v)}
							<td>
								<button
									type="button"
									class="cell"
									class:none={v == null}
									class:zero={v === 0}
									class:few={v != null && !c?.enough_data}
									class:top={lvl === STEPS.length}
									class:sel={isSel(w, p.key)}
									style:background={v == null ? undefined : stepBg(lvl)}
									aria-pressed={isSel(w, p.key)}
									onclick={() => toggle(w, p.key)}
								>
									<span aria-hidden="true">{v == null ? '–' : fmt(v)}</span>
									<span class="sr">{c ? describe(v, c.days, c.enough_data) : 'brak danych'}</span>
								</button>
							</td>
						{/each}
					{/if}
					<td class="day">
						<button
							type="button"
							class="cell daycell"
							class:none={d?.average_kcal == null}
							class:few={d != null && d.average_kcal != null && !d.enough_data}
							class:sel={isSel(w, null)}
							aria-pressed={isSel(w, null)}
							onclick={() => toggle(w, null)}
						>
							<span aria-hidden="true">{d?.average_kcal == null ? '–' : fmt(d.average_kcal)}</span>
							<span class="sr">{d ? describe(d.average_kcal, d.days, d.enough_data) : 'brak danych'}</span>
						</button>
					</td>
				</tr>
			{/each}
		</tbody>
	</table>

	<p class="detail" aria-live="polite">
		{#if detail}{detail}{:else}<span class="hint">Dotknij komórki, by zobaczyć, z ilu dni jest średnia.</span>{/if}
	</p>

	<div class="legend">
		{#if hasMap}
			<div class="scale" role="group" aria-label="Skala: średnie kcal w porze dnia">
				<span class="sw zero">0</span>
				{#each legendSteps as s (s.lvl)}
					<span class="sw" class:top={s.lvl === STEPS.length} style:background={stepBg(s.lvl)}>{fmt(s.upTo)}</span>
				{/each}
				<span class="unit">kcal (do)</span>
			</div>
			<ul class="keys">
				<li><span class="sw none">–</span>brak danych (nie było takiego dnia)</li>
				<li><span class="sw zero">0</span>nic nie jedzono o tej porze</li>
				<li><span class="sw few">·</span>przerywana ramka: mało dni, bez wniosków</li>
			</ul>
		{:else}
			<ul class="keys">
				<li><span class="sw none">–</span>brak dni z wpisami</li>
				<li><span class="sw few">·</span>przerywana ramka: mało dni, bez wniosków</li>
			</ul>
		{/if}
	</div>

	{#snippet note()}<p class="note">
		{#if hasMap}
			Mapa: średnie kcal w porach dnia z {days(tod.days)} od {plDate(tod.from)}. „Cały dzień”: wszystkie dni z
			wpisami od {plDate(patterns.window.from)} do {plDate(patterns.window.to)}, więc liczby się nie sumują.
		{:else}
			Średnie z dni z wpisami od {plDate(patterns.window.from)} do {plDate(patterns.window.to)}.
		{/if}
		Godziny posiłków zapisujemy od {plDate(tod.times_since)}; starsze wpisy nie trafiają do mapy.
		{#if tod.skipped_days > 0}
			Pominięto {days(tod.skipped_days)}, w których zbyt wiele kcal nie ma godziny.
		{/if}
		Dni bez wpisów to brak danych, nie zero. Dzisiejszy dzień nie jest liczony. Strefa czasowa: {patterns.timezone}.
		Wniosek pojawia się dopiero przy różnicy co najmniej {patterns.thresholds.min_diff_kcal} kcal (cały dzień) lub
		{patterns.thresholds.min_part_diff_kcal} kcal (pora dnia), utrzymanej w co najmniej
		{patterns.thresholds.min_consistent_pct}% dni danego dnia tygodnia i wyraźnej względem zwykłego rozrzutu.
		Pokazujemy wszystkie wnioski o całych dniach i najwyżej {patterns.thresholds.max_part_conclusions} najsilniejsze
		wnioski o porach dnia.
	</p>{/snippet}
	{#if more}<details><summary>{more}</summary>{@render note()}</details>{:else}{@render note()}{/if}
</div>

<style>
	.wh { container-type: inline-size; font-size: 0.9rem; }
	.sr {
		position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
		overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0;
	}
	.state { margin: 0 0 0.75rem; color: var(--text-2); line-height: 1.45; }

	.concl { list-style: none; margin: 0 0 0.9rem; padding: 0; display: flex; flex-direction: column; gap: 0.45rem; }
	.concl li { display: flex; align-items: flex-start; gap: 0.5rem; line-height: 1.4; color: var(--text-1); }
	.ic {
		flex: none; display: grid; place-items: center; width: 1.5rem; height: 1.5rem; border-radius: 8px;
		background: var(--surface-2); color: var(--text-2); margin-top: -0.05rem;
	}
	.n { color: var(--text-3); font-size: 0.8rem; white-space: nowrap; }

	table { width: 100%; table-layout: fixed; border-collapse: separate; border-spacing: 2px; margin: 0 -2px; font-variant-numeric: tabular-nums; }
	table.nomap { max-width: 14rem; }
	.corner { width: 1.6rem; }
	thead th { font-size: 0.7rem; font-weight: 600; color: var(--text-2); padding: 0 0 0.25rem; vertical-align: bottom; line-height: 1.15; }
	.hrs { display: block; font-weight: 400; color: var(--text-3); font-size: 0.66rem; }
	.short { display: none; }
	th.wd { font-size: 0.75rem; font-weight: 600; color: var(--text-2); text-align: left; padding: 0; }
	abbr { text-decoration: none; }
	th.day, td.day { padding-left: 0.4rem; border-left: 1px solid var(--border-strong); }
	thead th.day { width: 3.4rem; }

	td { padding: 0; }
	.cell {
		box-sizing: border-box; width: 100%; height: 2.1rem; padding: 0; border-radius: 7px;
		border: 1.5px solid transparent; color: var(--text-1); font-size: 0.75rem; font-weight: 600;
		font-variant-numeric: tabular-nums; display: grid; place-items: center; line-height: 1;
	}
	.cell.top { color: var(--bg); }
	.cell.zero { color: var(--text-2); font-weight: 500; }
	.cell.none { background: transparent; color: var(--text-3); font-weight: 400; border-color: var(--border); }
	.cell.few { border-style: dashed; border-color: var(--text-2); }
	.cell.daycell { background: transparent; border-color: var(--border-strong); }
	.cell.daycell.few { border-color: var(--text-2); }
	.cell.daycell.none { border-color: var(--border); }
	.cell:focus-visible { outline: 2px solid var(--text-1); outline-offset: 1px; }
	.cell.sel { outline: 2px solid var(--text-1); outline-offset: 1px; }

	.detail { margin: 0.5rem 0 0.6rem; min-height: 1.3em; font-size: 0.82rem; color: var(--text-1); line-height: 1.4; }
	.hint { color: var(--text-3); }

	.legend { display: flex; flex-direction: column; gap: 0.45rem; font-size: 0.76rem; color: var(--text-2); }
	.scale { display: flex; flex-wrap: wrap; align-items: center; gap: 3px; }
	.scale .unit { color: var(--text-3); margin-left: 0.3rem; }
	.keys { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 0.35rem 0.9rem; }
	.keys li { display: inline-flex; align-items: center; gap: 0.4rem; }
	.sw {
		box-sizing: border-box; min-width: 2.1rem; height: 1.4rem; padding: 0 0.25rem; border-radius: 6px;
		display: inline-grid; place-items: center; font-size: 0.68rem; font-weight: 600; color: var(--text-1);
		border: 1.5px solid transparent; font-variant-numeric: tabular-nums;
	}
	.sw.top { color: var(--bg); }
	.sw.zero { background: var(--surface-2); color: var(--text-2); font-weight: 500; }
	.sw.none { background: transparent; color: var(--text-3); border-color: var(--border); font-weight: 400; }
	.sw.few { background: transparent; border-style: dashed; border-color: var(--text-2); min-width: 1.6rem; }

	summary { padding: 0.8rem 0; color: var(--text-2); cursor: pointer; }
	.note { margin: 0.7rem 0 0; font-size: 0.75rem; color: var(--text-3); line-height: 1.45; }

	@container (max-width: 30rem) {
		.full { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
		.short { display: inline; }
		thead th.day { width: 2.5rem; }
		thead th { font-size: 0.64rem; letter-spacing: -0.01em; }
		.hrs { font-size: 0.6rem; }
		th.day, td.day { padding-left: 0.25rem; }
		.cell { font-size: 0.68rem; letter-spacing: -0.01em; }
	}
</style>
