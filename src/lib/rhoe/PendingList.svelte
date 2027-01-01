<script lang="ts">
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import CloudOff from '@lucide/svelte/icons/cloud-off';
	import X from '@lucide/svelte/icons/x';
	import { useUi } from './msgs';
	import { queue, type ServerPending } from './queue.svelte';

	/** Co jeszcze nie jest wpisem: czeka w telefonie, liczy się na serwerze albo się nie udało. */
	const ui = useUi();
	const kind = (mime: string | null | undefined, text: string) => text || (mime?.startsWith('audio/') ? ui().t.voiceMeal : ui().t.photoMeal);
	let fixing = $state<number | null>(null);
	let note = $state('');
	async function retry(p: ServerPending) {
		try {
			await queue.retryServer(p.id, note.trim() || undefined);
			fixing = null;
			note = '';
		} catch {
			queue.say({ text: ui().t.retryLater, bad: true });
		}
	}
</script>

{#if queue.outgoing.length || queue.open.length}
	<ul class="rh-list" aria-live="polite">
		{#each queue.outgoing as m (m.key)}
			<li class="line">
				{#if queue.sending && !m.error}<LoaderCircle size={17} class="spin" />{:else}<CloudOff size={17} />{/if}
				<span class="name">{kind(m.image?.mimeType, m.text)}<small>{m.error ?? (queue.sending ? ui().t.sending : ui().t.waitingHere)}</small></span>
				{#if m.error}<button class="rh-btn bare" onclick={() => queue.retry(m)}>{ui().t.retry}</button>{/if}
				<button class="rh-btn bare square" onclick={() => queue.discard(m.key)} aria-label={ui().t.discard}><X size={17} /></button>
			</li>
		{/each}
		{#each queue.open as p (p.id)}
			<li>
				<div class="line">
					{#if p.status === 'error'}<span class="rh-dot" style:--c="var(--carbs)"></span>{:else}<LoaderCircle size={17} class="spin" />{/if}
					<span class="name">{kind(p.mime, p.text)}<small>{p.status === 'error' ? ui().t.failed : p.status === 'processing' ? ui().t.analysing : ui().t.queued}</small></span>
					{#if p.status === 'error' && fixing !== p.id}<button class="rh-btn bare" onclick={() => ((fixing = p.id), (note = ''))}>{ui().t.retry}</button>{/if}
					{#if p.status !== 'processing'}<button class="rh-btn bare square" onclick={() => queue.cancelServer(p.id)} aria-label={ui().t.discard}><X size={17} /></button>{/if}
				</div>
				{#if fixing === p.id}
					<form class="rh-row fix" onsubmit={(e) => (e.preventDefault(), retry(p))}>
						<input class="rh-field" bind:value={note} placeholder={ui().t.addDetails} aria-label={ui().t.addDetails} maxlength="1000" />
						<button class="rh-btn">{ui().t.retry}</button>
					</form>
				{/if}
			</li>
		{/each}
	</ul>
{/if}

<style>
	.line { display: flex; align-items: center; gap: 0.6rem; min-height: 52px; }
	.line :global(svg) { flex: none; color: var(--text-3); }
	.name { flex: 1; min-width: 0; font-family: var(--sentence); font-size: 1.05rem; line-height: 1.2; overflow: hidden; text-overflow: ellipsis; }
	small { display: block; color: var(--text-3); font-size: 0.82rem; }
	.fix { padding-bottom: 0.6rem; }
</style>
