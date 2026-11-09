<script lang="ts">
	/**
	 * Szczegóły składników: rozbicie węglowodanów (złożone / cukry / błonnik) i tłuszczów
	 * (nasycone / jedno- / wielonienasycone) oraz minerały i witaminy jako % RWS.
	 * Odcienie w obrębie makro to stopnie jego koloru; tożsamość niesie zawsze podpis obok.
	 */
	import { NUTRIENTS, type Nutrients } from '../nutrients';
	import Wheat from '@lucide/svelte/icons/wheat';
	import Droplet from '@lucide/svelte/icons/droplet';
	import Pill from '@lucide/svelte/icons/pill';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import CircleX from '@lucide/svelte/icons/circle-x';
	import CircleDashed from '@lucide/svelte/icons/circle-dashed';

	let {
		values,
		carbs,
		fat,
		status = false,
		inProgress = false,
		coverage = null
	}: {
		values: Nutrients;
		carbs: number | null;
		fat: number | null;
		/** pokaż ocenę limitów (cukry, nasycone, sód, błonnik) — dla sumy dnia */
		status?: boolean;
		/** dzień trwa — niedobór błonnika to jeszcze nie porażka */
		inProgress?: boolean;
		coverage?: { with: number; total: number } | null;
	} = $props();

	const def = (k: string) => NUTRIENTS.find((n) => n.key === k)!;
	const fmt = (v: number | null | undefined, unit = 'g') =>
		v == null ? '—' : v.toLocaleString('pl-PL', { maximumFractionDigits: unit === 'g' ? 1 : v < 10 ? 1 : 0 });

	interface Part {
		key: string;
		label: string;
		value: number;
		shade: number;
	}
	function split(total: number | null, parts: { key: string; label: string; value: number | undefined; shade: number }[], rest: { label: string; shade: number }) {
		const known = parts.filter((p) => p.value != null) as Part[];
		if (total == null || total <= 0 || known.length === 0) return null;
		const sum = known.reduce((s, p) => s + p.value, 0);
		const out = [...known];
		const remainder = Math.round((total - sum) * 10) / 10;
		if (remainder > 0.05) out.unshift({ key: 'rest', label: rest.label, value: remainder, shade: rest.shade });
		const scale = Math.max(total, sum);
		return out.map((p) => ({ ...p, pct: (p.value / scale) * 100 }));
	}

	// część wpisów bez danych szczegółowych — reszty nie da się nazwać „złożonymi”
	const partial = $derived(!!coverage && coverage.with < coverage.total);
	// węglowodany: reszta po odjęciu cukrów i błonnika ≈ złożone (skrobia)
	const carbParts = $derived(
		split(carbs, [
			{ key: 'sugars', label: 'Cukry proste', value: values.sugars, shade: 55 },
			{ key: 'fiber', label: 'Błonnik', value: values.fiber, shade: 28 }
		], { label: partial ? 'Złożone i bez danych' : 'Złożone', shade: 100 })
	);
	// tłuszcze: bez danych o jedno-/wielonienasyconych reszta to „nienasycone i inne”
	const fatParts = $derived(
		split(fat, [
			{ key: 'sat_fat', label: 'Nasycone', value: values.sat_fat, shade: 100 },
			{ key: 'mono_fat', label: 'Jednonienasycone', value: values.mono_fat, shade: 60 },
			{ key: 'poly_fat', label: 'Wielonienasycone', value: values.poly_fat, shade: 35 }
		], { label: partial ? 'Pozostałe i bez danych' : values.mono_fat != null || values.poly_fat != null ? 'Inne' : 'Nienasycone i inne', shade: 45 })
	);

	const micros = $derived(
		NUTRIENTS.filter((n) => n.group === 'micro' && values[n.key] != null).map((n) => {
			const v = values[n.key]!;
			const pct = n.ref ? (v / n.ref) * 100 : 0;
			return { ...n, value: v, pct };
		})
	);

	/** ocena dla limitów: cukry / nasycone / sód (max) i błonnik (min) */
	function verdict(key: 'sugars' | 'sat_fat' | 'sodium' | 'fiber') {
		const v = values[key];
		const d = def(key);
		if (!status || v == null || d.ref == null) return null;
		const ok = d.kind === 'max' ? v <= d.ref : v >= d.ref;
		const state = ok ? 'good' : d.kind === 'min' && inProgress ? 'neutral' : 'bad';
		return { ok, state, text: `${fmt(v, d.unit)}/${fmt(d.ref, d.unit)} ${d.unit}`, title: d.kind === 'max' ? `limit ${d.ref} ${d.unit}` : `minimum ${d.ref} ${d.unit}` };
	}
	const checks = $derived(
		(['sugars', 'fiber', 'sat_fat', 'sodium'] as const).map((k) => ({ key: k, label: def(k).short, v: verdict(k) })).filter((c) => c.v)
	);
</script>

{#if carbParts || fatParts || micros.length}
	<div class="panel">
		{#if checks.length}
			<div class="checks">
				{#each checks as c (c.key)}
					<span class="check {c.v!.state}" title={c.v!.title}>
						{#if c.v!.state === 'good'}<CircleCheck size={13} strokeWidth={2.5} />{:else if c.v!.state === 'bad'}<CircleX size={13} strokeWidth={2.5} />{:else}<CircleDashed size={13} strokeWidth={2.5} />{/if}
						{c.label}<b>{c.v!.text}</b>
					</span>
				{/each}
			</div>
		{/if}

		{#each [{ key: 'carbs', icon: Wheat, title: 'Węglowodany', total: carbs, parts: carbParts }, { key: 'fat', icon: Droplet, title: 'Tłuszcze', total: fat, parts: fatParts }] as g (g.key)}
			{#if g.parts}
				<div class="group {g.key}">
					<div class="head"><g.icon size={14} /><span>{g.title}</span><b>{fmt(g.total)} g</b></div>
					<div class="bar" role="img" aria-label={g.parts.map((p) => `${p.label} ${fmt(p.value)} g`).join(', ')}>
						{#each g.parts as p (p.key)}
							<i style:width="{p.pct}%" style:--shade="{p.shade}%"></i>
						{/each}
					</div>
					<div class="legend">
						{#each g.parts as p (p.key)}
							<span><i style:--shade="{p.shade}%"></i>{p.label}<b>{fmt(p.value)} g</b></span>
						{/each}
					</div>
				</div>
			{/if}
		{/each}

		{#if micros.length}
			<div class="group micro">
				<div class="head"><Pill size={14} /><span>Witaminy i minerały</span><small>% dziennej normy</small></div>
				<ul>
					{#each micros as m (m.key)}
						<li class:over={m.kind === 'max' && m.pct > 100} title="{m.label}: {fmt(m.value, m.unit)} {m.unit} z {m.ref} {m.unit}{m.kind === 'max' ? ' (limit)' : ''}">
							<span class="name">{m.short}</span>
							<span class="track"><i style:width="{Math.min(m.pct, 100)}%"></i></span>
							<span class="val">{fmt(m.value, m.unit)}<small> {m.unit}</small></span>
							<span class="pct">{Math.round(m.pct)}%</span>
						</li>
					{/each}
				</ul>
			</div>
		{/if}

		{#if coverage && coverage.with < coverage.total}
			<p class="coverage">Dane szczegółowe z {coverage.with} z {coverage.total} wpisów — sumy mogą być zaniżone.</p>
		{/if}
	</div>
{:else}
	<p class="empty">Brak danych szczegółowych{coverage ? ' dla wpisów z tego dnia' : ' dla tego wpisu'}.</p>
{/if}

<style>
	.panel { display: flex; flex-direction: column; gap: 0.9rem; }
	.checks { display: flex; flex-wrap: wrap; gap: 0.35rem; }
	.check { display: inline-flex; align-items: center; gap: 0.3rem; border-radius: 999px; padding: 0.22rem 0.6rem; font-size: 0.78rem; font-variant-numeric: tabular-nums; }
	.check b { font-weight: 600; margin-left: 0.15rem; }
	.check.good { color: var(--good); background: color-mix(in srgb, var(--good) 12%, transparent); }
	.check.neutral { color: var(--text-2); background: var(--surface-2); }
	.check.bad { color: var(--bad-text); background: color-mix(in srgb, var(--bad) 16%, transparent); }

	.group { --c: var(--neutral); }
	.group.carbs { --c: var(--carbs); }
	.group.fat { --c: var(--fat); }
	.head { display: flex; align-items: center; gap: 0.4rem; font-size: 0.82rem; font-weight: 600; margin-bottom: 0.4rem; }
	.head :global(svg) { color: var(--c); }
	.head b, .head small { margin-left: auto; font-variant-numeric: tabular-nums; }
	.head small { color: var(--text-3); font-weight: 400; font-size: 0.72rem; }
	.bar { display: flex; gap: 2px; height: 10px; border-radius: 999px; overflow: hidden; background: var(--track); }
	.bar i, .legend i { background: color-mix(in srgb, var(--c) var(--shade), var(--surface-2)); }
	.bar i { display: block; min-width: 3px; }
	.legend { display: flex; flex-wrap: wrap; gap: 0.3rem 0.85rem; margin-top: 0.45rem; font-size: 0.78rem; color: var(--text-2); }
	.legend span { display: inline-flex; align-items: center; gap: 0.35rem; }
	.legend i { width: 9px; height: 9px; border-radius: 3px; display: inline-block; }
	.legend b { color: var(--text-1); font-weight: 600; font-variant-numeric: tabular-nums; }

	ul { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 0.35rem 0.9rem; }
	li { display: grid; grid-template-columns: 4.6rem 1fr auto; grid-template-rows: auto auto; column-gap: 0.4rem; align-items: center; font-size: 0.78rem; }
	.name { color: var(--text-2); grid-row: 1; }
	.val { grid-row: 1; grid-column: 2 / 3; text-align: right; font-variant-numeric: tabular-nums; color: var(--text-1); }
	.val small { color: var(--text-3); }
	.pct { grid-row: 1; grid-column: 3; color: var(--text-3); font-variant-numeric: tabular-nums; min-width: 2.6rem; text-align: right; }
	.track { grid-row: 2; grid-column: 1 / -1; height: 4px; border-radius: 999px; background: var(--track); overflow: hidden; margin-top: 0.2rem; }
	.track i { display: block; height: 100%; border-radius: 999px; background: var(--neutral); }
	li.over .track i { background: var(--bad); }
	li.over .pct { color: var(--bad-text); }

	.coverage, .empty { margin: 0; font-size: 0.75rem; color: var(--text-3); }
</style>
