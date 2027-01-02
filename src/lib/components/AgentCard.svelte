<script lang="ts">
	/** Ustawienia → Agent AI: tokeny MCP i instrukcja podłączenia agenta (Claude Code, Claude Desktop, inne). */
	import { invalidateAll } from '$app/navigation';
	import { readJson } from '../http';
	import Bot from '@lucide/svelte/icons/bot';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import Copy from '@lucide/svelte/icons/copy';
	import Check from '@lucide/svelte/icons/check';
	import Trash from '@lucide/svelte/icons/trash';
	import Plus from '@lucide/svelte/icons/plus';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import MessageSquare from '@lucide/svelte/icons/message-square';

	interface ApiToken {
		id: number;
		name: string;
		prefix: string;
		scope: 'full' | 'read' | 'goals';
		created_at: string;
		last_used_at: string | null;
	}
	let { tokens, mcpUrl, onError }: { tokens: ApiToken[]; mcpUrl: string; onError: (e: unknown) => void } = $props();

	let name = $state('');
	let scope = $state<'full' | 'read' | 'goals'>('full');
	let busy = $state(false);
	let fresh = $state<string | null>(null);
	let copied = $state<string | null>(null);
	let armed = $state<number | null>(null);
	let tab = $state<'code' | 'desktop' | 'other'>('code');

	const SCOPES = [
		{ key: 'full', label: 'Pełny dostęp', hint: 'Agent może czytać, dodawać, poprawiać i usuwać wpisy.' },
		{ key: 'read', label: 'Tylko odczyt', hint: 'Agent widzi posiłki, podsumowania i wagę, ale niczego nie zmieni i nie zużyje limitu analiz AI.' },
		{ key: 'goals', label: 'Odczyt i cele', hint: 'Jak tylko odczyt, a do tego agent może ustawić limit kalorii i minimum białka. Wpisów nie zmieni.' }
	] as const;

	const token = $derived(fresh ?? '<TWÓJ_TOKEN>');
	const snippets = $derived({
		code: `claude mcp add --transport http --scope user fitdrift ${mcpUrl} \\\n  --header "Authorization: Bearer ${token}"`,
		desktop: JSON.stringify(
			{
				mcpServers: {
					fitdrift: {
						command: 'npx',
						args: ['-y', 'mcp-remote', mcpUrl, '--header', 'Authorization:${FITDRIFT_AUTH}'],
						env: { FITDRIFT_AUTH: `Bearer ${token}` }
					}
				}
			},
			null,
			2
		),
		other: JSON.stringify({ mcpServers: { fitdrift: { url: mcpUrl, headers: { Authorization: `Bearer ${token}` } } } }, null, 2)
	});
	const TABS = [
		{ key: 'code', label: 'Claude Code', hint: 'Wklej w terminalu. Potem w Claude Code: /mcp, żeby sprawdzić połączenie.' },
		{ key: 'desktop', label: 'Claude Desktop', hint: 'Ustawienia → Developer → Edit Config, dopisz do claude_desktop_config.json i zrestartuj aplikację. Wymaga Node.js.' },
		{ key: 'other', label: 'Cursor i inne', hint: 'Format mcp.json — Cursor, Windsurf, VS Code i inni klienci obsługujący zdalne serwery HTTP z nagłówkami.' }
	] as const;

	const when = (iso: string | null) =>
		iso ? new Date(iso).toLocaleString('pl-PL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'nigdy';

	async function copy(text: string, key: string) {
		try {
			await navigator.clipboard.writeText(text);
			copied = key;
			setTimeout(() => copied === key && (copied = null), 1500);
		} catch (e) {
			onError(e);
		}
	}

	async function create() {
		busy = true;
		try {
			const res = await fetch('/api/tokens', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ name: name.trim() || undefined, scope })
			});
			const d = await readJson(res, 'Nie udało się utworzyć tokenu');
			fresh = d.token;
			name = '';
			await invalidateAll();
		} catch (e) {
			onError(e);
		} finally {
			busy = false;
		}
	}

	async function revoke(id: number) {
		if (armed !== id) {
			armed = id;
			return;
		}
		busy = true;
		try {
			const res = await fetch(`/api/tokens?id=${id}`, { method: 'DELETE' });
			await readJson(res, 'Nie udało się usunąć tokenu');
			armed = null;
			await invalidateAll();
		} catch (e) {
			onError(e);
		} finally {
			busy = false;
		}
	}
</script>

<section class="card">
	<h2 class="card-title"><Bot size={17} />Agent AI <span class="badge">MCP</span></h2>
	<p class="lead">
		Podłącz Claude, Cursora albo innego agenta. Napiszesz mu „zjadłam kolbę kukurydzy o 11” — a on doda posiłek, sprawdzi
		ile białka brakuje albo podsumuje tydzień.
	</p>

	{#if tokens.length}
		<ul class="tokens">
			{#each tokens as t (t.id)}
				<li>
					<span class="key"><KeyRound size={15} /></span>
					<div class="meta">
						<strong>{t.name}</strong>
						<span>{t.prefix}… · {{ full: 'pełny dostęp', read: 'tylko odczyt', goals: 'odczyt i cele' }[t.scope]} · użyty: {when(t.last_used_at)}</span>
					</div>
					<button
						class="revoke"
						class:armed={armed === t.id}
						onclick={() => revoke(t.id)}
						onblur={() => armed === t.id && (armed = null)}
						disabled={busy}
						aria-label={armed === t.id ? 'Potwierdź unieważnienie' : `Unieważnij token ${t.name}`}
					>
						<Trash size={15} />{#if armed === t.id}<span>Unieważnić?</span>{/if}
					</button>
				</li>
			{/each}
		</ul>
	{/if}

	<div class="tabs scope" role="group" aria-label="Zakres tokenu">
		{#each SCOPES as s (s.key)}
			<button aria-pressed={scope === s.key} class:active={scope === s.key} onclick={() => (scope = s.key)}>{s.label}</button>
		{/each}
	</div>
	<p class="hint">{SCOPES.find((s) => s.key === scope)!.hint}</p>
	<div class="create">
		<input bind:value={name} placeholder="Nazwa, np. Claude na laptopie" maxlength="60" aria-label="Nazwa tokenu" onkeydown={(e) => e.key === 'Enter' && create()} />
		<button class="primary add" onclick={create} disabled={busy}><Plus size={17} strokeWidth={2.5} />Token</button>
	</div>

	{#if fresh}
		<div class="fresh">
			<p><TriangleAlert size={15} />Skopiuj teraz — po odświeżeniu strony token nie będzie już widoczny.</p>
			<div class="code-row">
				<code>{fresh}</code>
				<button class="icon-btn" onclick={() => copy(fresh!, 'token')} aria-label="Kopiuj token">
					{#if copied === 'token'}<Check size={16} />{:else}<Copy size={16} />{/if}
				</button>
			</div>
		</div>
	{/if}

	<h3 class="sub">Instalacja</h3>
	<div class="tabs" role="tablist">
		{#each TABS as t (t.key)}
			<button role="tab" aria-selected={tab === t.key} class:active={tab === t.key} onclick={() => (tab = t.key)}>{t.label}</button>
		{/each}
	</div>
	<p class="hint">{TABS.find((t) => t.key === tab)!.hint}</p>
	<div class="snippet">
		<pre>{snippets[tab]}</pre>
		<button class="icon-btn" onclick={() => copy(snippets[tab], tab)} aria-label="Kopiuj">
			{#if copied === tab}<Check size={16} />{:else}<Copy size={16} />{/if}
		</button>
	</div>
	{#if !fresh}<p class="hint">Wygeneruj token, a podstawi się w polecenie automatycznie.</p>{/if}

	<h3 class="sub">Przykłady</h3>
	<ul class="examples">
		<li><MessageSquare size={14} />„Zjadłam kolbę kukurydzy z masłem o 11, dodaj do FitDrift”</li>
		<li><MessageSquare size={14} />„Ile białka mi dziś brakuje i co mogę zjeść na kolację?”</li>
		<li><MessageSquare size={14} />„Jak mi poszedł ten tydzień z kaloriami?”</li>
		<li><MessageSquare size={14} />„Ważę dziś 74,8 kg”</li>
	</ul>
</section>

<style>
	.badge { font-size: 0.68rem; font-weight: 700; letter-spacing: 0.04em; background: color-mix(in srgb, var(--neutral) 18%, transparent); color: var(--neutral); border-radius: 999px; padding: 0.1rem 0.45rem; }
	.lead { margin: -0.25rem 0 0.9rem; color: var(--text-2); font-size: 0.88rem; line-height: 1.5; }
	.tokens { list-style: none; margin: 0 0 0.75rem; padding: 0; display: flex; flex-direction: column; gap: 0.4rem; }
	.tokens li { display: flex; align-items: center; gap: 0.65rem; background: var(--surface-2); border-radius: 14px; padding: 0.5rem 0.5rem 0.5rem 0.65rem; }
	.key { width: 1.9rem; height: 1.9rem; border-radius: 50%; display: grid; place-items: center; background: var(--bg); color: var(--neutral); flex: none; }
	.meta { flex: 1; min-width: 0; display: flex; flex-direction: column; }
	.meta strong { font-size: 0.9rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.meta span { font-size: 0.75rem; color: var(--text-3); font-variant-numeric: tabular-nums; }
	button.revoke { display: inline-flex; align-items: center; gap: 0.3rem; background: none; border: none; color: var(--text-3); padding: 0.45rem; border-radius: 999px; font-size: 0.8rem; }
	button.revoke:hover:not(:disabled) { color: var(--bad-text); }
	button.revoke.armed { background: var(--bad); color: #fff; padding: 0.4rem 0.75rem; font-weight: 600; }
	.create { display: flex; gap: 0.5rem; }
	.create input { flex: 1; min-width: 0; }
	.create button { flex: none; }
	.fresh { margin-top: 0.75rem; padding: 0.75rem; border-radius: 14px; background: color-mix(in srgb, var(--neutral) 12%, transparent); border: 1px solid color-mix(in srgb, var(--neutral) 40%, transparent); }
	.fresh p { display: flex; align-items: center; gap: 0.4rem; margin: 0 0 0.5rem; font-size: 0.82rem; color: var(--text-2); }
	.code-row { display: flex; align-items: center; gap: 0.5rem; }
	.code-row code { flex: 1; min-width: 0; overflow-wrap: anywhere; font-size: 0.8rem; background: var(--bg); padding: 0.5rem 0.65rem; border-radius: 10px; }
	.sub { font-size: 0.78rem; text-transform: uppercase; letter-spacing: 0.04em; color: var(--text-3); margin: 1.2rem 0 0.5rem; }
	.tabs { display: flex; gap: 0.25rem; background: var(--bg); border-radius: 999px; padding: 0.2rem; }
	.tabs button { flex: 1; background: none; border: none; border-radius: 999px; padding: 0.4rem 0.3rem; font-size: 0.8rem; color: var(--text-3); white-space: nowrap; }
	.tabs button.active { background: var(--surface-2); color: var(--text-1); font-weight: 600; }
	.hint { margin: 0.5rem 0; font-size: 0.78rem; color: var(--text-3); line-height: 1.45; }
	.snippet { position: relative; }
	.snippet pre { margin: 0; padding: 0.7rem 2.9rem 0.7rem 0.75rem; background: var(--bg); border: 1px solid var(--border); border-radius: 12px; font-size: 0.74rem; line-height: 1.5; color: var(--text-2); white-space: pre-wrap; overflow-wrap: anywhere; }
	.snippet .icon-btn { position: absolute; top: 0.35rem; right: 0.35rem; width: 2rem; height: 2rem; }
	.examples { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.35rem; }
	.examples li { display: flex; align-items: flex-start; gap: 0.45rem; font-size: 0.84rem; color: var(--text-2); }
	.examples :global(svg) { color: var(--text-3); flex: none; margin-top: 0.2rem; }
</style>
