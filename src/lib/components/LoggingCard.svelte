<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import X from '@lucide/svelte/icons/x';
	import { call } from '../rhoe/api';

	/** Automatyczne przyjmowanie szacunków, język nowych widoków i zapamiętane produkty. */
	interface Preference {
		id: number;
		phrase: string;
		product: { name: string; brand?: string | null };
	}
	let { review, lang, preferences, theme }: { review: string; lang: string; preferences: Preference[]; theme: string } = $props();
	let error = $state('');
	const LEVELS = [
		['never', 'Przyjmuj wszystkie'],
		['low', 'Oznacz niepewne'],
		['medium', 'Oznacz niepewne i średnio pewne'],
		['always', 'Oznacz każdy']
	];
	async function run(send: () => Promise<unknown>) {
		error = '';
		try {
			await send();
		} catch (e) {
			error = e instanceof Error && e.message !== 'offline' ? e.message : 'Brak połączenia.';
		}
		await invalidateAll();
	}
</script>

<section class="card">
	<h2 class="card-title"><Sparkles size={17} />Zapisywanie posiłków</h2>
	<label class="field">
		<span>Szacunki AI ze zdjęć, opisów i nagrań</span>
		<select value={review} onchange={(e) => { const v = e.currentTarget.value; void run(() => call('/api/settings', 'POST', { review: v })); }}>
			{#each LEVELS as [v, label] (v)}<option value={v}>{label}</option>{/each}
		</select>
	</label>
	{#if theme === 'rhoe'}
		<label class="field">
			<span>Język / Language</span>
			<select value={lang} onchange={(e) => { const v = e.currentTarget.value; void run(() => call('/api/settings', 'POST', { lang: v })); }}>
				<option value="pl">Polski</option>
				<option value="en">English (Today, Diary)</option>
			</select>
		</label>
	{/if}
	{#if preferences.length}
		<h3>Zapamiętane produkty</h3>
		<ul>
			{#each preferences as p (p.id)}
				<li>
					<input value={p.phrase} maxlength="150" aria-label="Nazwa dla: {p.product.name}" onchange={(e) => { const v = e.currentTarget.value; void run(() => call('/api/food/preferences', 'PATCH', { id: p.id, phrase: v })); }} />
					<span>{p.product.name}{#if p.product.brand}<small>{p.product.brand}</small>{/if}</span>
					<button class="icon-btn" aria-label="Zapomnij: {p.phrase}" onclick={() => run(() => call(`/api/food/preferences?id=${p.id}`, 'DELETE'))}><X size={17} /></button>
				</li>
			{/each}
		</ul>
	{/if}
	{#if error}<p class="bad" role="alert">{error}</p>{/if}
</section>

<style>
	.field { display: flex; flex-direction: column; gap: 0.3rem; margin-bottom: 0.8rem; font-size: 0.85rem; color: var(--text-3); }
	h3 { margin: 1rem 0 0.4rem; font-size: 0.9rem; font-weight: 600; }
	ul { list-style: none; margin: 0; padding: 0; }
	li { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr) auto; align-items: center; gap: 0.6rem; padding: 0.35rem 0; font-size: 0.9rem; }
	li input { min-width: 0; }
	small { display: block; color: var(--text-3); }
</style>
