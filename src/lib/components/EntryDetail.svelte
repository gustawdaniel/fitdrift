<script lang="ts">
	import type { FoodLog } from '../types';
	import { readJson } from '../http';
	import MacroBar from './MacroBar.svelte';
	import SourceIcon from './SourceIcon.svelte';
	import Trash from '@lucide/svelte/icons/trash';
	import Check from '@lucide/svelte/icons/check';
	import Minus from '@lucide/svelte/icons/minus';
	import Plus from '@lucide/svelte/icons/plus';
	import Flame from './KcalIcon.svelte';
	import Beef from '@lucide/svelte/icons/beef';
	import Wheat from '@lucide/svelte/icons/wheat';
	import Droplet from '@lucide/svelte/icons/droplet';
	import Clock from '@lucide/svelte/icons/clock';
	import Camera from '@lucide/svelte/icons/camera';
	import EyeOff from '@lucide/svelte/icons/eye-off';
	import NutrientPanel from './NutrientPanel.svelte';
	import { pickNutrients } from '../nutrients';

	interface Goals {
		budget_kcal: number;
		protein_min_g: number | null;
		carbs_max_g: number | null;
		fat_max_g: number | null;
	}

	let {
		entry,
		goals,
		onChanged,
		onError
	}: {
		entry: FoodLog;
		goals: Goals;
		onChanged: () => Promise<void>;
		onError: (e: unknown) => void;
	} = $props();

	interface Meta {
		source?: string;
		items?: { name: string; grams: number; calories: number }[];
		note?: string | null;
		confidence?: string;
		portion?: { label: string; grams: number };
		brand?: string | null;
		photo_key?: string | null;
	}
	const meta = $derived.by((): Meta => {
		try {
			return entry.meta ? JSON.parse(entry.meta) : {};
		} catch {
			return {};
		}
	});

	let qty = $state<number | null>(null);
	let busy = $state(false);
	let confirmDelete = $state(false);
	let showPhoto = $state(false);
	let photoError = $state('');

	$effect(() => {
		qty = entry.quantity;
	});
	$effect(() => {
		void entry.id;
		showPhoto = false;
		photoError = '';
	});

	const fmt = (n: number | null | undefined, d = 0) =>
		n == null ? '—' : n.toLocaleString('pl-PL', { maximumFractionDigits: d });
	const share = (v: number | null, target: number | null) =>
		v == null || target == null || target <= 0 ? null : (v / target) * 100;

	// udział wpisu w dziennych celach — mini-pierścienie
	const rings = $derived(
		[
			{ key: 'kcal', icon: Flame, pct: share(entry.calories, goals.budget_kcal), title: 'limitu kalorii' },
			{ key: 'protein', icon: Beef, pct: share(entry.protein, goals.protein_min_g), title: 'minimum białka' },
			{ key: 'carbs', icon: Wheat, pct: share(entry.carbs, goals.carbs_max_g), title: 'limitu węglowodanów' },
			{ key: 'fat', icon: Droplet, pct: share(entry.fat, goals.fat_max_g), title: 'limitu tłuszczu' }
		].filter((r) => r.pct != null) as { key: string; icon: typeof Flame; pct: number; title: string }[]
	);
	const R = 15;
	const C = 2 * Math.PI * R;

	const nutrients = $derived(pickNutrients(entry));

	const step = $derived(meta.portion ? 0.5 : (entry.quantity ?? 0) >= 100 ? 10 : 1);
	const changed = $derived(qty != null && qty > 0 && qty !== entry.quantity);
	const unitLabel = $derived(meta.portion ? meta.portion.label : (entry.units ?? 'g'));

	function bump(dir: 1 | -1) {
		const next = Math.round(((qty ?? 0) + dir * step) * 100) / 100;
		if (next > 0) qty = next;
	}

	async function rescale() {
		if (!changed) return;
		busy = true;
		try {
			const res = await fetch('/api/logs', {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ id: entry.id, quantity: qty })
			});
			const d = await readJson(res, 'Błąd zapisu');
			await onChanged();
		} catch (e) {
			onError(e);
		} finally {
			busy = false;
		}
	}

	async function setTime(e: Event) {
		const value = (e.currentTarget as HTMLInputElement).value || null;
		if (value === entry.eaten_time) return;
		busy = true;
		try {
			const res = await fetch('/api/logs', {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ id: entry.id, eaten_time: value })
			});
			const d = await readJson(res, 'Błąd zapisu godziny');
			await onChanged();
		} catch (err) {
			onError(err);
		} finally {
			busy = false;
		}
	}

	async function remove() {
		if (!confirmDelete) {
			confirmDelete = true;
			return;
		}
		busy = true;
		try {
			const res = await fetch(`/api/logs?id=${entry.id}`, { method: 'DELETE' });
			const d = await readJson(res, 'Błąd usuwania');
			await onChanged();
		} catch (e) {
			onError(e);
		} finally {
			busy = false;
		}
	}
</script>

<div class="detail">
	<div class="top">
		<div class="mb"><MacroBar protein={entry.protein} carbs={entry.carbs} fat={entry.fat} labels height={8} /></div>
		<label class="time" title="Godzina posiłku">
			<Clock size={15} />
			<input type="time" value={entry.eaten_time ?? ''} onchange={setTime} disabled={busy} aria-label="Godzina posiłku" />
		</label>
		{#if meta.source}<SourceIcon source={meta.source} confidence={meta.confidence} />{/if}
	</div>

	{#if rings.length}
		<div class="rings" aria-label="Udział w dziennych celach">
			{#each rings as r (r.key)}
				{@const Icon = r.icon}
				<div class="ring {r.key}" title="{Math.round(r.pct)}% {r.title}">
					<svg viewBox="0 0 40 40" width="44" height="44" aria-hidden="true">
						<circle class="bg" cx="20" cy="20" r={R} />
						<circle
							class="fg"
							cx="20"
							cy="20"
							r={R}
							stroke-dasharray="{(Math.min(r.pct, 100) / 100) * C} {C}"
							transform="rotate(-90 20 20)"
						/>
					</svg>
					<span class="icon"><Icon size={15} strokeWidth={2.25} /></span>
					<strong>{Math.round(r.pct)}%</strong>
				</div>
			{/each}
		</div>
	{/if}

	<NutrientPanel values={nutrients} carbs={entry.carbs} fat={entry.fat} />

	{#if meta.items?.length}
		<ul class="items">
			{#each meta.items as it, i (i)}
				<li><span>{it.name}</span><span class="muted">{fmt(it.grams)} g</span><span class="num">{fmt(it.calories)}</span></li>
			{/each}
		</ul>
	{/if}
	{#if meta.note}<p class="muted">{meta.note}</p>{/if}

	{#if meta.photo_key}
		<div class="photo-box">
			<button
				type="button"
				class="photo-toggle"
				aria-expanded={showPhoto}
				onclick={() => {
					showPhoto = !showPhoto;
					photoError = '';
				}}
			>
				{#if showPhoto}<EyeOff size={15} />Ukryj zdjęcie{:else}<Camera size={15} />Pokaż zdjęcie{/if}
			</button>
			{#if showPhoto}
				{#if photoError}
					<p class="muted">{photoError}</p>
				{:else}
					<img
						class="meal-photo"
						src="/api/meals/{entry.id}/photo"
						alt="Zdjęcie posiłku: {entry.name}"
						onerror={() => (photoError = 'Nie udało się załadować zdjęcia.')}
					/>
				{/if}
			{/if}
		</div>
	{/if}

	<div class="actions">
		{#if entry.quantity != null && entry.quantity > 0}
			<div class="stepper" title="Ilość ({unitLabel})">
				<button class="icon-btn" onclick={() => bump(-1)} aria-label="Mniej"><Minus size={16} /></button>
				<input type="number" inputmode="decimal" min="0.1" step={step} bind:value={qty} aria-label="Ilość" />
				<button class="icon-btn" onclick={() => bump(1)} aria-label="Więcej"><Plus size={16} /></button>
				<span class="unit">{unitLabel}</span>
			</div>
			{#if changed}
				<button class="icon-btn primary" onclick={rescale} disabled={busy} aria-label="Zapisz nową ilość" title="Przelicz i zapisz">
					<Check size={18} strokeWidth={2.5} />
				</button>
			{/if}
		{/if}
		<button
			class="icon-btn danger"
			class:armed={confirmDelete}
			onclick={remove}
			onblur={() => (confirmDelete = false)}
			disabled={busy}
			aria-label={confirmDelete ? 'Potwierdź usunięcie' : 'Usuń wpis'}
			title={confirmDelete ? 'Kliknij ponownie, żeby usunąć' : 'Usuń wpis'}
		>
			<Trash size={17} />{#if confirmDelete}<span>Usuń?</span>{/if}
		</button>
	</div>
</div>

<style>
	.detail { padding: 0.8rem 0.85rem; margin: 0 0 0.6rem; background: var(--surface-2); border-radius: 16px; display: flex; flex-direction: column; gap: 0.8rem; }
	.top { display: flex; align-items: flex-start; gap: 0.75rem; }
	.mb { flex: 1 1 auto; min-width: 0; }
	.time { display: inline-flex; align-items: center; gap: 0.3rem; background: var(--bg); border-radius: 999px; padding: 0 0.3rem 0 0.6rem; color: var(--text-3); flex: none; }
	.time input { background: none; border: none; padding: 0.35rem 0.2rem; font-size: 0.9rem; font-variant-numeric: tabular-nums; color: var(--text-1); width: 5.2rem; }
	.time input:focus { outline: none; }
	/* własna ikona zegara po lewej — natywna w Chrome dublowała ją */
	.time input::-webkit-calendar-picker-indicator { display: none; }
	.time:focus-within { outline: 2px solid color-mix(in srgb, var(--neutral) 60%, transparent); }

	.rings { display: flex; gap: 0.9rem; flex-wrap: wrap; }
	.ring { --c: var(--neutral); position: relative; display: flex; flex-direction: column; align-items: center; gap: 0.15rem; width: 44px; }
	.ring.protein { --c: var(--protein); }
	.ring.carbs { --c: var(--carbs); }
	.ring.fat { --c: var(--fat); }
	.ring .bg { fill: none; stroke: var(--track); stroke-width: 4.5; }
	.ring .fg { fill: none; stroke: var(--c); stroke-width: 4.5; stroke-linecap: round; transition: stroke-dasharray 0.3s; }
	.ring .icon { position: absolute; top: 0; left: 0; width: 44px; height: 44px; display: grid; place-items: center; color: var(--c); }
	.ring strong { font-size: 0.75rem; font-variant-numeric: tabular-nums; color: var(--text-2); }


	.items { list-style: none; margin: 0; padding: 0; font-size: 0.85rem; }
	.items li { display: flex; gap: 0.6rem; padding: 0.22rem 0; border-bottom: 1px dashed var(--grid); }
	.items li:last-child { border-bottom: none; }
	.items li span:first-child { flex: 1 1 auto; min-width: 0; }
	.num { font-variant-numeric: tabular-nums; min-width: 3rem; text-align: right; }
	.muted { color: var(--text-3); font-size: 0.82rem; margin: 0; }
	.photo-box { display: flex; flex-direction: column; align-items: flex-start; gap: 0.5rem; }
	.photo-toggle { display: inline-flex; align-items: center; gap: 0.4rem; padding: 0.4rem 0.75rem; border-radius: 999px; border: 1px solid var(--border); background: var(--surface); color: var(--text-2); font-size: 0.82rem; cursor: pointer; }
	.photo-toggle:hover { background: var(--border); color: var(--text-1); }
	.meal-photo { display: block; width: 100%; max-height: 22rem; object-fit: contain; border-radius: 12px; background: var(--bg); }

	.actions { display: flex; align-items: center; gap: 0.5rem; }
	.stepper { display: flex; align-items: center; gap: 0.25rem; background: var(--bg); border-radius: 999px; padding: 0.2rem; margin-right: auto; min-width: 0; }
	.stepper input { width: 3.6rem; text-align: center; background: none; border: none; color: var(--text-1); font-size: 1rem; font-family: inherit; font-variant-numeric: tabular-nums; padding: 0.3rem 0; -moz-appearance: textfield; appearance: textfield; }
	.stepper input::-webkit-inner-spin-button, .stepper input::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
	.stepper input:focus { outline: none; }
	.unit { color: var(--text-3); font-size: 0.8rem; padding: 0 0.6rem 0 0.2rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 9rem; }

	.icon-btn { width: 2.25rem; height: 2.25rem; padding: 0; border-radius: 50%; display: grid; place-items: center; background: var(--surface); border: none; color: var(--text-2); cursor: pointer; flex: none; transition: background 0.15s, color 0.15s, transform 0.1s; }
	.icon-btn:hover:not(:disabled) { background: var(--border); color: var(--text-1); }
	.icon-btn:active:not(:disabled) { transform: scale(0.92); }
	.stepper .icon-btn { width: 2rem; height: 2rem; background: var(--surface-2); }
	.icon-btn.primary { background: var(--neutral); color: #fff; }
	.icon-btn.danger { color: var(--text-3); }
	.icon-btn.danger:hover:not(:disabled) { color: var(--bad-text); background: color-mix(in srgb, var(--bad) 15%, transparent); }
	.icon-btn.danger.armed { background: var(--bad); color: #fff; width: auto; border-radius: 999px; padding: 0 0.85rem; display: inline-flex; gap: 0.35rem; font-size: 0.85rem; font-weight: 600; }
	.icon-btn:disabled { opacity: 0.5; cursor: default; }
</style>
