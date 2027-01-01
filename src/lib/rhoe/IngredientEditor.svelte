<script lang="ts">
	import { onMount, tick } from 'svelte';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Check from '@lucide/svelte/icons/check';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import Plus from '@lucide/svelte/icons/plus';
	import Send from '@lucide/svelte/icons/send-horizontal';
	import Undo from '@lucide/svelte/icons/undo-2';
	import { energyOf } from '../chartData';
	import { mealTotals, parseMeta, toMeal, type MealDiff, type MealItem, type MealOp } from '../meal';
	import { itemError } from '../uncertainty';
	import type { FoodLog, Per100, Portion } from '../types';
	import AmountPicker from './AmountPicker.svelte';
	import { ApiError, call } from './api';
	import type { Media } from './capture';
	import { useUi } from './msgs';
	import ProductSearch from './ProductSearch.svelte';
	import type { Found } from './products';
	import VoiceButton from './VoiceButton.svelte';

	type Entry = FoodLog & { tag?: string };
	interface Answer {
		entry: Entry;
		diff?: MealDiff;
		can_undo: boolean;
	}
	/** Składniki wpisu z poprawianiem w miejscu. Każda zmiana to osobna operacja; reszta posiłku zostaje nietknięta. */
	let { entry, onChanged }: { entry: Entry; onChanged: () => void | Promise<void> } = $props();
	const ui = useUi();
	// własna, świeższa kopia wpisu: odpowiedź serwera po zapisie wyprzedza odświeżenie strony
	let current = $state.raw<Entry | null>(null);
	const shown = $derived(current?.id === entry.id ? current : entry);
	const meal = $derived(toMeal(shown));
	const photo = $derived(parseMeta(shown.meta).source === 'photo');
	const totals = $derived(mealTotals(meal.items));
	const shares = $derived.by(() => {
		const e = energyOf(totals.kcal ?? 0, totals.protein ?? 0, totals.carbs ?? 0, totals.fat ?? 0);
		return (['protein', 'carbs', 'fat'] as const).map((key) => ({ key, part: totals.kcal ? e[key] / totals.kcal : 0 }));
	});
	let canUndo = $state(false);
	let diff = $state.raw<MealDiff | null>(null);
	let busy = $state<'' | 'save' | 'correct'>('');
	let error = $state('');
	let text = $state('');
	let recording = $state(false);

	let open = $state<string | null>(null);
	let grams = $state<number | null>(null);
	let portion = $state<Portion | null>(null);
	let mode = $state<'amount' | 'replace' | 'values'>('amount');
	let query = $state('');
	let values = $state<Per100>({ kcal: null, protein: null, fat: null, carbs: null });
	let adding = $state(false);
	let picked = $state.raw<Found | null>(null);

	const base = $derived(`/api/meals/${entry.id}`);
	onMount(async () => {
		try {
			accept(await call<Answer>(base));
		} catch {
			// bez sieci lista zostaje z tego, co przyszło ze stroną
		}
	});

	function accept(a: Answer) {
		current = a.entry;
		canUndo = a.can_undo;
	}
	function explain(e: unknown) {
		const err = e as ApiError;
		const t = ui().t;
		if (err.code === 'conflict' && err.data.entry) {
			accept(err.data as unknown as Answer);
			void onChanged();
		}
		error = { conflict: t.conflict, not_understood: t.notUnderstood, quota: t.quota, offline: t.offline, ai_unavailable: t.aiDown }[err.code ?? ''] ?? (ui().lang === 'pl' ? err.message : t.retryLater);
	}
	async function run(kind: 'save' | 'correct', send: () => Promise<Answer>): Promise<boolean> {
		if (busy) return false;
		busy = kind;
		error = '';
		try {
			const a = await send();
			accept(a);
			diff = a.diff ?? null;
			open = null;
			adding = false;
			picked = null;
			void onChanged();
			return true;
		} catch (e) {
			explain(e);
			return false;
		} finally {
			busy = '';
		}
	}
	const patch = (ops: MealOp[]) => run('save', () => call<Answer>(base, 'PATCH', { ops, tag: shown.tag }));
	const undo = async () => {
		if (await run('save', () => call<Answer>(`${base}/undo`, 'POST', {}))) diff = null;
	};
	async function correct(body: { text?: string; audio?: string }) {
		if (await run('correct', () => call<Answer>(`${base}/correct`, 'POST', body, { timeout: 90_000, retry: false }))) text = '';
	}
	const onVoice = (m: Media) => correct({ audio: m.data });

	function toggle(it: MealItem) {
		error = '';
		adding = false;
		if (open === it.id) return (open = null);
		open = it.id;
		mode = 'amount';
		grams = it.grams || null;
		portion = it.portion ?? null;
		query = '';
		const p = it.per100;
		values = { kcal: p?.kcal ?? null, protein: p?.protein ?? null, fat: p?.fat ?? null, carbs: p?.carbs ?? null };
	}
	function saveAmount(it: MealItem) {
		if (!grams) return;
		void patch(portion ? [{ op: 'set_portion', item: it.id, portion: { label: portion.label, grams: portion.grams }, amount: grams / portion.grams }] : it.portion ? [{ op: 'set_portion', item: it.id, portion: null }, { op: 'set_quantity', item: it.id, grams }] : [{ op: 'set_quantity', item: it.id, grams }]);
	}
	const clean = ({ portions: _p, grams: _g, ...product }: Found) => product;
	const SOURCES = { ai: 'AI', usda: 'USDA', off: 'Open Food Facts', recipe: '', manual: '', unknown: '' } as const;
	const MACROS = ['kcal', 'protein', 'carbs', 'fat'] as const;
	const unit = { kcal: 'kcal', protein: 'g', carbs: 'g', fat: 'g' };
	const label = (m: (typeof MACROS)[number]) => (m === 'kcal' ? 'kcal' : ui().t[m]);
	const changedTotals = $derived(diff ? MACROS.filter((m) => diff!.before[m] !== diff!.after[m]) : []);
	async function startAdd() {
		adding = true;
		open = null;
		picked = null;
		query = '';
		await tick();
		document.getElementById(`add-${entry.id}`)?.focus();
	}
</script>

<div class="editor" aria-busy={busy !== ''}>
	<form class="say" onsubmit={(e) => (e.preventDefault(), text.trim().length > 1 && correct({ text: text.trim() }))}>
		{#if recording}<p class="rh-text listening" role="status">{ui().t.listening}…</p>
		{:else}<input class="rh-field" bind:value={text} disabled={busy !== ''} maxlength="1000" placeholder={ui().t.correctPlaceholder} aria-label={ui().t.correct} enterkeyhint="send" />{/if}
		{#if text.trim().length > 1 && !recording}
			<button class="rh-btn square" disabled={busy !== ''} aria-label={ui().t.correct}>{#if busy === 'correct'}<LoaderCircle size={20} class="spin" />{:else}<Send size={20} />{/if}</button>
		{:else}
			<VoiceButton bind:recording {onVoice} onProblem={(t) => (error = t)} disabled={busy !== ''} />
		{/if}
	</form>

	<div role="status">
		{#if busy === 'correct'}<p class="rh-text">{ui().t.correcting}</p>{/if}
		{#if error}<p class="rh-text error">{error}</p>{/if}
		{#if diff && !busy}
			<div class="diff">
				<div>
					{#each diff.items as d, i (i)}
						<p class="rh-text">
							{#if d.kind === 'added'}+ {d.name}, {ui().num(d.grams[1])} g
							{:else if d.kind === 'removed'}− <s>{d.name}</s>
							{:else}{#if d.was}<s>{d.was}</s>{' '}{/if}{d.name}{#if d.grams[0] !== d.grams[1]}, <span class="rh-num">{ui().num(d.grams[0], 1)} → {ui().num(d.grams[1], 1)} g</span>{/if}{/if}
						</p>
					{/each}
					<p class="sums rh-num">
						{#each changedTotals as m (m)}
							<span>{label(m)} {ui().num(diff.before[m], 1)} <ArrowRight size={13} aria-label={ui().t.after} /> <strong>{ui().num(diff.after[m], 1)}</strong></span>
						{:else}{ui().t.noChange}{/each}
					</p>
				</div>
			</div>
		{/if}
	</div>

	<div class="rh-row title">
		<h3 class="rh-label">{ui().t.ingredients}</h3>
		{#if canUndo}<button class="rh-btn bare" onclick={undo} disabled={busy !== ''}><Undo size={17} />{ui().t.undo}</button>{/if}
	</div>

	<ul class="rh-list">
		{#each meal.items as it (it.id)}
			<li>
				<button class="item" aria-expanded={open === it.id} onclick={() => toggle(it)}>
					<span class="name">
						{it.name}
						<small>
							{[it.brand, it.source === 'ai' ? (it.verified ? '' : ui().t.estimated) : SOURCES[it.source], it.verified ? ui().t.verified : '', it.preference_id ? ui().t.remembered : ''].filter(Boolean).join(' · ')}
							{#if it.was}<br />{ui().t.from} {it.was}{/if}
						</small>
					</span>
					<span class="rh-num amount">{it.grams ? `${ui().num(it.grams, 1)} g` : ui().t.unknownGrams}<small>{ui().num(it.calories)} ±{ui().num(itemError(it, photo))} kcal</small></span>
				</button>
				{#if open === it.id}
					<div class="edit">
						{#if mode === 'amount'}
							<div class="rh-row wrap">
								<AmountPicker bind:grams bind:portion portions={it.portion ? [it.portion] : []} />
								{#if grams && (grams !== it.grams || portion?.label !== it.portion?.label)}
									<button class="rh-btn main" onclick={() => saveAmount(it)} disabled={busy !== ''}><Check size={18} /><span>{ui().t.save}{it.per100?.kcal != null ? `, ${ui().num((it.per100.kcal * grams) / 100)} kcal` : ''}</span></button>
								{/if}
							</div>
							<div class="rh-row wrap">
								<button class="rh-btn" onclick={() => ((mode = 'replace'), (query = it.was ?? it.name))}>{ui().t.replace}</button>
								{#if it.grams}<button class="rh-btn" onclick={() => (mode = 'values')}>{ui().t.values}</button>{/if}
								{#if !it.verified}<button class="rh-btn" onclick={() => patch([{ op: 'verify', item: it.id }])} disabled={busy !== ''}><Check size={17} />{ui().t.looksRight}</button>{/if}
								{#if meal.items.length > 1}<button class="rh-btn danger" onclick={() => patch([{ op: 'remove', item: it.id }])} disabled={busy !== ''}>{ui().t.remove}</button>{/if}
							</div>
						{:else if mode === 'replace'}
							<input class="rh-field" type="search" bind:value={query} aria-label={ui().t.search} />
							<ProductSearch {query} onPick={(p) => patch([{ op: 'replace', item: it.id, product: clean(p), ...(it.grams ? {} : { grams: p.grams }) }])} />
							<button class="rh-btn bare" onclick={() => (mode = 'amount')}>{ui().t.back}</button>
						{:else}
							<div class="values">
								{#each MACROS as m (m)}
									<label><span class="rh-label">{label(m)}</span><input class="rh-field rh-num" type="number" inputmode="decimal" min="0" max={m === 'kcal' ? 1000 : 100} step="any" bind:value={values[m]} /></label>
								{/each}
							</div>
							<div class="rh-row">
								<button class="rh-btn main" disabled={busy !== '' || values.kcal == null} onclick={() => patch([{ op: 'set_values', item: it.id, per100: $state.snapshot(values) }])}>{ui().t.save}</button>
								<button class="rh-btn bare" onclick={() => (mode = 'amount')}>{ui().t.back}</button>
							</div>
						{/if}
					</div>
				{/if}
			</li>
		{/each}
	</ul>

	{#if adding}
		<div class="edit">
			{#if picked}
				<p class="rh-text">{picked.name}</p>
				<div class="rh-row wrap">
					<AmountPicker bind:grams bind:portion portions={picked.portions} />
					<button class="rh-btn main" disabled={!grams || busy !== ''} onclick={() => patch([{ op: 'add', product: clean(picked!), grams: grams! }])}>{ui().t.add}</button>
				</div>
			{:else}
				<input id="add-{entry.id}" class="rh-field" type="search" bind:value={query} placeholder={ui().t.search} aria-label={ui().t.search} />
				<ProductSearch {query} onPick={(p) => ((picked = p), (grams = p.grams), (portion = null))} />
			{/if}
			<button class="rh-btn bare" onclick={() => (picked ? (picked = null) : (adding = false))}>{ui().t.back}</button>
		</div>
	{:else}
		<button class="rh-btn bare add" onclick={startAdd}><Plus size={18} />{ui().t.addIngredient}</button>
	{/if}

	<!-- koryto to cały posiłek; niewypełniony koniec to kalorie, których makra nie tłumaczą -->
	<div class="total rh-num">
		<div class="shares" style:grid-template-columns={shares.map((m) => `minmax(max-content, ${Math.max(m.part, 0.001)}fr)`).join(' ')}>
			{#each shares as m (m.key)}<span class="{m.key}-c">{label(m.key)}<b>{ui().num(totals[m.key], 1)} {unit[m.key]}</b></span>{/each}
		</div>
		<div class="trough" aria-hidden="true"><div>{#each shares as m (m.key)}<i class={m.key} style:width="{m.part * 100}%"></i>{/each}</div></div>
		<p><span>{ui().t.total}</span><strong>{ui().num(totals.kcal)} kcal</strong></p>
	</div>
</div>

<style>
	.editor { display: flex; flex-direction: column; gap: 0.6rem; }
	.say { display: flex; gap: 0.5rem; align-items: center; }
	.listening { flex: 1; color: var(--bad-text); }
	.error { color: var(--bad-text); }
	.diff { padding: 0.6rem 0.8rem; border-radius: 12px; background: var(--face); }
	.diff s { color: var(--text-3); }
	.sums { display: flex; flex-wrap: wrap; gap: 0.2rem 0.9rem; margin: 0.3rem 0 0; font-size: 0.85rem; color: var(--text-2); }
	.sums span { display: inline-flex; align-items: center; gap: 0.25rem; }
	.sums strong { color: var(--text-1); }
	.title { justify-content: space-between; min-height: 44px; }
	.item { display: flex; justify-content: space-between; align-items: center; gap: 1rem; width: 100%; min-height: 54px; padding: 0.45rem 0; border: 0; border-radius: 0; background: none; color: var(--text-1); text-align: left; font-weight: inherit; }
	.name { min-width: 0; overflow-wrap: anywhere; font-family: var(--sentence); font-size: 1.1rem; line-height: 1.25; }
	.amount { flex: none; text-align: right; font-size: 0.95rem; }
	small { display: block; color: var(--text-3); font-size: 0.82rem; }
	small:empty { display: none; }
	.edit { display: flex; flex-direction: column; gap: 0.6rem; padding: 0.2rem 0 0.9rem; }
	.wrap { flex-wrap: wrap; }
	.values { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 0.5rem; }
	.values input { padding: 0.5rem; }
	.add { align-self: flex-start; padding-left: 0; }
	.total { padding-top: 0.9rem; border-top: 1px solid var(--grid); font-size: 0.9rem; }
	.shares { display: grid; gap: 0.6rem; font-size: 0.82rem; }
	.shares span { white-space: nowrap; }
	.shares b { display: block; color: var(--text-1); font-size: 0.95rem; }
	.trough { margin: 0.45rem 0 0.6rem; padding: 3px; background: var(--track); border-radius: 4px; }
	.trough div { display: flex; height: 14px; mask: repeating-linear-gradient(90deg, #000 0 calc(5% - 2px), transparent calc(5% - 2px) 5%); }
	.trough i { height: 100%; transition: width 0.4s; }
	.trough .protein { background: var(--protein); }
	.trough .carbs { background: var(--carbs); }
	.trough .fat { background: var(--fat); }
	:global(:root[data-theme='rhoe']) .trough { margin-inline: 5px; background: #000; border-radius: 0; box-shadow: inset 0 0 0 1px #ffffff2e; transform: skewX(-24deg); }
	.total p { display: flex; justify-content: space-between; align-items: baseline; margin: 0; color: var(--text-2); }
	.total strong { color: var(--text-1); font-size: 1.15rem; }
	@media (prefers-reduced-motion: reduce) { .trough i { transition: none; } }
</style>
