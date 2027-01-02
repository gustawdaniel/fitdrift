<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { reportError } from '../../lib/report';
	import Settings from '@lucide/svelte/icons/settings';
	import Target from '@lucide/svelte/icons/target';
	import Flame from '../../lib/components/KcalIcon.svelte';
	import Beef from '@lucide/svelte/icons/beef';
	import Wheat from '@lucide/svelte/icons/wheat';
	import Droplet from '@lucide/svelte/icons/droplet';
	import User from '@lucide/svelte/icons/user';
	import CalendarDays from '@lucide/svelte/icons/calendar-days';
	import Ruler from '@lucide/svelte/icons/ruler';
	import Bug from '@lucide/svelte/icons/bug';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Check from '@lucide/svelte/icons/check';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import LogOut from '@lucide/svelte/icons/log-out';
	import Palette from '@lucide/svelte/icons/palette';
	import Heart from '@lucide/svelte/icons/heart';
	import Salad from '@lucide/svelte/icons/salad';
	import Orbit from '@lucide/svelte/icons/orbit';
	import LoggingCard from '../../lib/components/LoggingCard.svelte';
	import Trash from '@lucide/svelte/icons/trash';
	import LegalFooter from '../../lib/components/LegalFooter.svelte';
	import AgentCard from '../../lib/components/AgentCard.svelte';
	import GoogleFitCard from '../../lib/components/GoogleFitCard.svelte';

	let { data } = $props();

	let budgetInput = $state<number | null>(null);
	let proteinInput = $state<number | null>(null);
	let carbsInput = $state<number | null>(null);
	let fatInput = $state<number | null>(null);
	let goalInput = $state<number | null>(null);
	let sexInput = $state<'male' | 'female'>('male');
	let birthInput = $state('');
	let heightInput = $state<number | null>(null);
	let msg = $state<{ kind: 'good' | 'bad'; text: string } | null>(null);
	let busy = $state(false);
	let confirmDelete = $state(false);

	// kolory podglądu = tokeny motywu (app.css); kolejność: akcent, białko, węgle, tłuszcz
	const THEMES = [
		{ key: 'default', label: 'Klasyczny', icon: Salad, bg: '#14171e', colors: ['#3b82f6', '#8f6cf2', '#1597b5', '#c98316'] },
		{ key: 'pink', label: 'Róż', icon: Heart, bg: '#1b1220', colors: ['#fa26a0', '#a46bff', '#12a6b8', '#c98316'] },
		{ key: 'rhoe', label: 'Rhoe', icon: Orbit, bg: '#071210', colors: ['#ff1a2e', '#ab8cff', '#4fd8f2', '#f6b24e'] }
	] as const;
	// nadpisywany od razu przy kliknięciu, potem wraca do wartości z serwera
	let theme = $derived(data.settings.theme);

	async function selectTheme(key: (typeof THEMES)[number]['key']) {
		if (key === theme) return;
		const prev = theme;
		theme = key;
		document.documentElement.dataset.theme = key;
		try {
			const res = await fetch('/api/settings', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ theme: key })
			});
			if (!res.ok) throw new Error((await res.json()).error ?? 'Błąd zapisu motywu');
			await invalidateAll();
		} catch (e) {
			theme = prev;
			document.documentElement.dataset.theme = prev;
			const text = e instanceof Error ? e.message : String(e);
			reportError(text, { kind: 'action' });
			msg = { kind: 'bad', text };
		}
	}

	async function deleteAccount() {
		if (!confirmDelete) {
			confirmDelete = true;
			return;
		}
		busy = true;
		try {
			const res = await fetch('/api/account', { method: 'DELETE' });
			if (!res.ok) throw new Error((await res.json()).error ?? 'Nie udało się usunąć konta');
			location.href = '/login';
		} catch (e) {
			const text = e instanceof Error ? e.message : String(e);
			reportError(text, { kind: 'action' });
			msg = { kind: 'bad', text };
			busy = false;
		}
	}

	$effect(() => {
		budgetInput = data.settings.budget_kcal;
		proteinInput = data.settings.protein_min_g;
		carbsInput = data.settings.carbs_max_g;
		fatInput = data.settings.fat_max_g;
		goalInput = data.settings.goal_weight;
		sexInput = data.settings.sex;
		birthInput = data.settings.birth_date ?? '';
		heightInput = data.settings.height_cm;
	});

	const fmt = (n: number) => Math.round(n).toLocaleString('pl-PL');

	async function save() {
		msg = null;
		busy = true;
		const body: Record<string, number | string | null> = {
			protein_min_g: proteinInput,
			carbs_max_g: carbsInput,
			fat_max_g: fatInput,
			goal_weight: goalInput,
			sex: sexInput
		};
		if (birthInput) body.birth_date = birthInput;
		if (budgetInput != null) body.budget_kcal = budgetInput;
		if (heightInput != null) body.height_cm = heightInput;
		try {
			const res = await fetch('/api/settings', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(body)
			});
			const d = await res.json();
			if (!res.ok) throw new Error(d.error ?? 'Błąd zapisu ustawień');
			msg = { kind: 'good', text: 'Zapisano' };
			await invalidateAll();
		} catch (e) {
			const text = e instanceof Error ? e.message : String(e);
			reportError(text, { kind: 'action', stack: e instanceof Error ? e.stack : undefined });
			msg = { kind: 'bad', text };
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head>
	<title>FitDrift — Ustawienia</title>
</svelte:head>

<main>
	<header class="page-head">
		<h1><span class="logo"><Settings size={18} strokeWidth={2.25} /></span>Ustawienia</h1>
	</header>

	<section class="card">
		<h2 class="card-title"><Palette size={17} />Motyw</h2>
		<div class="themes" role="radiogroup" aria-label="Motyw kolorystyczny">
			{#each THEMES as t (t.key)}
				<button
					class="theme"
					class:active={theme === t.key}
					role="radio"
					aria-checked={theme === t.key}
					onclick={() => selectTheme(t.key)}
					style:--accent={t.colors[0]}
					style:--preview-bg={t.bg}
				>
					<span class="preview">
						<span class="mark"><t.icon size={16} strokeWidth={2.25} /></span>
						<span class="dots">
							{#each t.colors as c (c)}<i style:background={c}></i>{/each}
						</span>
					</span>
					<span class="name">{t.label}{#if theme === t.key}<Check size={15} strokeWidth={2.75} />{/if}</span>
				</button>
			{/each}
		</div>
	</section>

	<section class="card">
		<h2 class="card-title"><Target size={17} />Cele dzienne</h2>
		<div class="grid">
			<label>
				<span class="field-label"><Flame size={14} class="kcal-c" />kcal maks.</span>
				<input type="number" inputmode="numeric" min="800" max="6000" step="10" bind:value={budgetInput} />
			</label>
			<label>
				<span class="field-label"><Beef size={14} class="protein-c" />Białko min. g</span>
				<input type="number" inputmode="numeric" min="10" max="400" step="5" bind:value={proteinInput} />
			</label>
			<label>
				<span class="field-label"><Wheat size={14} class="carbs-c" />Węgle maks. g</span>
				<input type="number" inputmode="numeric" min="10" max="800" step="5" bind:value={carbsInput} placeholder="—" />
			</label>
			<label>
				<span class="field-label"><Droplet size={14} class="fat-c" />Tłuszcz maks. g</span>
				<input type="number" inputmode="numeric" min="5" max="400" step="5" bind:value={fatInput} placeholder="—" />
			</label>
			<label>
				<span class="field-label"><Target size={14} />Waga cel kg</span>
				<input type="number" inputmode="decimal" min="20" max="400" step="0.1" bind:value={goalInput} />
			</label>
		</div>

		{#if data.suggestions}
			{@const sg = data.suggestions}
			<div class="suggest" title="Wzór Mifflin-St Jeor: {sg.age} lat, {sg.weight.toFixed(1)} kg, {data.settings.height_cm} cm, BMR {fmt(sg.bmr)} kcal">
				<div class="chips">
					<Flame size={14} class="kcal-c" />
					<button class="chip" onclick={() => (budgetInput = sg.tdee.sedentary - 500)}>{fmt(sg.tdee.sedentary - 500)} <small>↓ mało ruchu</small></button>
					<button class="chip" onclick={() => (budgetInput = sg.tdee.light - 500)}>{fmt(sg.tdee.light - 500)} <small>↓ lekki ruch</small></button>
					<button class="chip" onclick={() => (budgetInput = sg.tdee.sedentary)}>{fmt(sg.tdee.sedentary)} <small>= mało ruchu</small></button>
					<button class="chip" onclick={() => (budgetInput = sg.tdee.light)}>{fmt(sg.tdee.light)} <small>= lekki ruch</small></button>
				</div>
				<div class="chips">
					<Beef size={14} class="protein-c" />
					<button class="chip" onclick={() => (proteinInput = sg.protein.low)}>{sg.protein.low} g <small>1,6 g/kg</small></button>
					<button class="chip" onclick={() => (proteinInput = sg.protein.high)}>{sg.protein.high} g <small>2,2 g/kg</small></button>
				</div>
			</div>
		{/if}
	</section>

	<section class="card">
		<h2 class="card-title"><User size={17} />Profil</h2>
		<div class="grid">
			<label>
				<span class="field-label"><User size={14} />Płeć</span>
				<select bind:value={sexInput}>
					<option value="male">Mężczyzna</option>
					<option value="female">Kobieta</option>
				</select>
			</label>
			<label>
				<span class="field-label"><CalendarDays size={14} />Urodzony</span>
				<input type="date" bind:value={birthInput} />
			</label>
			<label>
				<span class="field-label"><Ruler size={14} />Wzrost cm</span>
				<input type="number" inputmode="decimal" min="100" max="250" step="0.5" bind:value={heightInput} />
			</label>
		</div>
	</section>

	<div class="actions">
		{#if msg}
			<span class="msg {msg.kind}">
				{#if msg.kind === 'good'}<CircleCheck size={16} />{:else}<TriangleAlert size={16} />{/if}{msg.text}
			</span>
		{/if}
		<button class="primary add" onclick={save} disabled={busy}><Check size={18} strokeWidth={2.5} />Zapisz</button>
	</div>

	<LoggingCard lang={data.settings.lang} preferences={data.preferences} theme={data.theme} />

	<GoogleFitCard
		status={data.googleFit}
		onError={(e) => {
			const text = e instanceof Error ? e.message : String(e);
			reportError(text, { kind: 'action' });
		}}
	/>

	<AgentCard
		tokens={data.tokens}
		mcpUrl={data.mcpUrl}
		onError={(e) => {
			const text = e instanceof Error ? e.message : String(e);
			reportError(text, { kind: 'action' });
			msg = { kind: 'bad', text };
		}}
	/>

	{#if data.user}
		{@const u = data.user}
		<section class="card account">
			{#if u.picture}
				<img src={u.picture} alt="" width="40" height="40" referrerpolicy="no-referrer" />
			{:else}
				<span class="avatar"><User size={20} /></span>
			{/if}
			<div class="who">
				<strong>{u.name ?? u.email}</strong>
				<span class="muted">{u.email}</span>
			</div>
			<form method="POST" action="/auth/logout">
				<button class="icon-btn" aria-label="Wyloguj" title="Wyloguj"><LogOut size={18} /></button>
			</form>
		</section>
	{/if}

	{#if data.owner}
		<a class="card link-row" href="/errors">
			<Bug size={17} /><span>Log błędów</span><ChevronRight size={16} />
		</a>
	{/if}

	<div class="danger-zone">
		<button
			class="delete"
			class:armed={confirmDelete}
			onclick={deleteAccount}
			onblur={() => (confirmDelete = false)}
			disabled={busy}
		>
			<Trash size={15} />{confirmDelete ? 'Na pewno? Usunie wszystkie wpisy' : 'Usuń konto'}
		</button>
	</div>

	<LegalFooter />
</main>

<style>
	.themes { display: grid; grid-template-columns: repeat(auto-fit, minmax(8.5rem, 1fr)); gap: 0.6rem; }
	button.theme { display: flex; flex-direction: column; gap: 0.5rem; padding: 0.5rem; border-radius: 16px; background: var(--surface-2); border: 2px solid transparent; text-align: left; }
	button.theme.active { border-color: var(--accent); }
	.preview { display: flex; align-items: center; justify-content: space-between; padding: 0.7rem; border-radius: 11px; background: var(--preview-bg); }
	.mark { width: 1.9rem; height: 1.9rem; border-radius: 9px; display: grid; place-items: center; color: #fff; background: var(--accent); }
	.dots { display: flex; gap: 0.25rem; }
	.dots i { width: 0.75rem; height: 0.75rem; border-radius: 50%; }
	.name { display: flex; align-items: center; justify-content: space-between; padding: 0 0.25rem 0.1rem; font-size: 0.9rem; font-weight: 600; }
	.name :global(svg) { color: var(--accent); }
	.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 0.6rem; }
	.grid label { display: flex; flex-direction: column; gap: 0.3rem; }
	.grid input, .grid select { width: 100%; min-width: 0; }
	.field-label { display: inline-flex; align-items: center; gap: 0.35rem; font-size: 0.78rem; color: var(--text-3); }
	.suggest { margin: 0.9rem 0 0; }
	.chips { display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem; margin: 0.4rem 0; }
	button.chip { padding: 0.3rem 0.7rem; font-size: 0.85rem; border-radius: 999px; border: none; font-variant-numeric: tabular-nums; }
	button.chip small { color: var(--text-3); }
	.actions { display: flex; align-items: center; justify-content: flex-end; gap: 0.75rem; }
	.msg { display: inline-flex; align-items: center; gap: 0.35rem; font-size: 0.88rem; }
	.link-row { display: flex; align-items: center; gap: 0.6rem; color: var(--text-2); text-decoration: none; padding: 0.9rem 1.1rem; }
	.link-row span { flex: 1; }
	.link-row :global(svg) { color: var(--text-3); }
	.link-row:hover { color: var(--text-1); }
	.account { display: flex; align-items: center; gap: 0.75rem; }
	.account img, .avatar { width: 40px; height: 40px; border-radius: 50%; flex: none; }
	.avatar { display: grid; place-items: center; background: var(--surface-2); color: var(--text-3); }
	.who { flex: 1; min-width: 0; display: flex; flex-direction: column; }
	.who strong, .who .muted { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.who .muted { font-size: 0.82rem; }
	.account form { margin: 0; }
	.danger-zone { display: flex; justify-content: center; margin-top: 1.5rem; }
	button.delete { display: inline-flex; align-items: center; gap: 0.4rem; background: none; border: none; color: var(--text-3); font-size: 0.85rem; border-radius: 999px; padding: 0.5rem 0.9rem; }
	button.delete:hover:not(:disabled) { color: var(--bad-text); }
	button.delete.armed { background: var(--bad); color: #fff; font-weight: 600; }
</style>
