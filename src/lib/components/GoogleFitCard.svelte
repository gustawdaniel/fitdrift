<script lang="ts">
	import { onMount } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { followFitJob, runFitJob, type FitJob } from '../fitJob';
	import { readJson } from '../http';
	import Activity from '@lucide/svelte/icons/activity';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import Unlink from '@lucide/svelte/icons/unlink';
	import Link2 from '@lucide/svelte/icons/link-2';
	import ShieldPlus from '@lucide/svelte/icons/shield-plus';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';

	interface FitStatus {
		job: FitJob | null;
		connected: boolean;
		connected_at: string | null;
		last_sync_at: string | null;
		last_error: string | null;
		scopes: string[];
		needs_upgrade: boolean;
		counts: { weights: number; days: number; sessions: number; points: number };
	}

	let { status, onError }: { status: FitStatus; onError: (e: unknown) => void } = $props();

	let busy = $state(false);
	let loading = $state(false);
	let armed = $state(false);
	let note = $state<{ kind: 'good' | 'bad'; text: string } | null>(null);

	const fitParam = $derived(page.url.searchParams.get('fit'));
	const fitError = $derived(page.url.searchParams.get('fit_error'));

	const when = (iso: string | null) =>
		iso ? new Date(iso).toLocaleString('pl-PL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'jeszcze nie';

	const FAILED = 'Nie udało się pobrać danych z Google Fit';
	async function track(run: () => Promise<FitJob>) {
		busy = true;
		loading = true;
		note = null;
		try {
			const { summary: d, history: h } = await run();
			if (d) note = { kind: 'good', text: `Zsynchronizowano: ${d.weights} wag, ${d.days} dni metryk, ${d.sessions} sesji, ${d.points.toLocaleString('pl-PL')} surowych punktów.` };
			else if (h) note = { kind: 'good', text: `Pobrano całą historię: ${h.days} dni i ${h.sessions} sesji.` };
		} catch (e) {
			note = { kind: 'bad', text: e instanceof Error ? e.message : 'Błąd synchronizacji' };
			onError(e);
		} finally {
			await invalidateAll();
			busy = loading = false;
		}
	}
	const sync = (days: number) => track(() => runFitJob({ days }, FAILED));
	// pobieranie mogło ruszyć przed wejściem na stronę, np. zaraz po połączeniu konta
	onMount(() => {
		const job = status.job;
		if (job?.state === 'running') void track(() => followFitJob(job.id, FAILED));
	});

	async function disconnect() {
		if (!armed) {
			armed = true;
			return;
		}
		busy = true;
		note = null;
		try {
			const res = await fetch('/api/google-fit', { method: 'DELETE' });
			await readJson(res, 'Nie udało się odłączyć Google Fit');
			armed = false;
			note = { kind: 'good', text: 'Odłączono Google Fit (zapisane dane zostają).' };
			await invalidateAll();
		} catch (e) {
			onError(e);
		} finally {
			busy = false;
		}
	}
</script>

<section class="card">
	<h2 class="card-title"><Activity size={17} />Google Fit <span class="badge">Auto-sync</span></h2>
	<p class="lead">
		Pobieraj automatycznie (raz na godzinę i na żądanie) wagę, % tkanki tłuszczowej, kroki, spalone kalorie, tętno, sen i treningi. Tylko odczyt.
	</p>

	{#if fitError}
		<p class="banner bad" role="alert"><TriangleAlert size={15} />{fitError}</p>
	{:else if fitParam === 'connected' && !note}
		<p class="banner good" role="status">
			<CircleCheck size={15} />Połączono z Google Fit.
		</p>
	{/if}

	{#if note}
		<p class="banner {note.kind}" role="status">
			{#if note.kind === 'good'}<CircleCheck size={15} />{:else}<TriangleAlert size={15} />{/if}{note.text}
		</p>
	{/if}

	{#if loading}<p class="lead" role="status">Pobieram dane w tle. Może to potrwać kilka minut, możesz w tym czasie zamknąć stronę.</p>{/if}

	{#if status.connected}
		<div class="meta">
			<span>Ostatnia synchronizacja: <strong>{when(status.last_sync_at)}</strong></span>
			<span>Zebrane: <strong>{status.counts.weights}</strong> wag · <strong>{status.counts.days}</strong> dni metryk · <strong>{status.counts.sessions}</strong> sesji · <strong>{status.counts.points.toLocaleString('pl-PL')}</strong> surowych punktów ({status.scopes.length} zakresów)</span>
			{#if status.last_error}
				<span class="err"><TriangleAlert size={14} />{status.last_error}</span>
			{/if}
		</div>
		<div class="row">
			{#if status.needs_upgrade}
				<a class="connect" href="/auth/google-fit"><ShieldPlus size={16} />Rozszerz uprawnienia (wszystkie dane)</a>
			{/if}
			<button class="primary" onclick={() => sync(90)} disabled={busy}>
				<RefreshCw size={15} class={busy ? 'spin' : ''} />Synchronizuj (90 dni)
			</button>
			<button class="ghost" onclick={() => sync(365)} disabled={busy}>Rok</button>
			<button
				class="disconnect"
				class:armed
				onclick={disconnect}
				onblur={() => (armed = false)}
				disabled={busy}
			>
				<Unlink size={15} />{armed ? 'Odłączyć?' : 'Odłącz'}
			</button>
		</div>
	{:else}
		<div class="row">
			<a class="connect" href="/auth/google-fit"><Link2 size={16} />Połącz z Google Fit</a>
		</div>
	{/if}
</section>

<style>
	.badge { font-size: 0.68rem; font-weight: 700; letter-spacing: 0.04em; background: color-mix(in srgb, var(--good) 18%, transparent); color: var(--good); border-radius: 999px; padding: 0.1rem 0.45rem; }
	.lead { margin: -0.25rem 0 0.9rem; color: var(--text-2); font-size: 0.88rem; line-height: 1.5; }
	.meta { display: flex; flex-direction: column; gap: 0.25rem; margin-bottom: 0.75rem; font-size: 0.82rem; color: var(--text-3); }
	.meta strong { color: var(--text-2); font-variant-numeric: tabular-nums; }
	.err { display: inline-flex; align-items: center; gap: 0.35rem; color: var(--bad-text); }
	.banner { display: flex; align-items: center; gap: 0.45rem; margin: 0 0 0.75rem; padding: 0.55rem 0.75rem; border-radius: 12px; font-size: 0.82rem; line-height: 1.4; }
	.banner.good { background: color-mix(in srgb, var(--good) 14%, transparent); color: var(--good); }
	.banner.bad { background: color-mix(in srgb, var(--bad) 14%, transparent); color: var(--bad-text); }
	.row { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; }
	.connect { display: inline-flex; align-items: center; gap: 0.45rem; padding: 0.55rem 0.95rem; border-radius: 999px; background: var(--neutral); color: #fff; text-decoration: none; font-size: 0.86rem; font-weight: 600; }
	.connect:hover { filter: brightness(1.08); }
	button.primary, button.ghost, button.disconnect { display: inline-flex; align-items: center; gap: 0.4rem; padding: 0.5rem 0.85rem; border-radius: 999px; border: 1px solid var(--border); font-size: 0.85rem; cursor: pointer; }
	button.primary { background: var(--neutral); border-color: transparent; color: #fff; font-weight: 600; }
	button.ghost { background: var(--surface-2); color: var(--text-2); }
	button.ghost:hover:not(:disabled) { color: var(--text-1); background: var(--border); }
	button.disconnect { margin-left: auto; background: none; border-color: transparent; color: var(--text-3); }
	button.disconnect:hover:not(:disabled) { color: var(--bad-text); }
	button.disconnect.armed { background: var(--bad); color: #fff; font-weight: 600; }
	button:disabled { opacity: 0.55; cursor: default; }
	:global(.spin) { animation: spin 0.9s linear infinite; }
	@keyframes spin { to { transform: rotate(360deg); } }
</style>
