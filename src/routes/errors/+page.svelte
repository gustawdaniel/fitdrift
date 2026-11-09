<script lang="ts">
	let { data } = $props();

	const time = (ts: string) =>
		new Date(ts).toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });

	function pretty(detail: string | null): string {
		if (!detail) return '';
		try {
			return JSON.stringify(JSON.parse(detail), null, 2);
		} catch {
			return detail;
		}
	}
</script>

<svelte:head>
	<title>FitDrift — błędy</title>
</svelte:head>

<main>
	<header>
		<a href="/settings">‹ Ustawienia</a>
		<h1>Błędy i ostrzeżenia</h1>
		<p class="muted">Ostatnie {data.errors.length} wpisów (serwer, Gemini, przeglądarka). Pełne logi: stdout procesu.</p>
	</header>

	{#if data.errors.length === 0}
		<p class="empty">✓ Brak zarejestrowanych błędów.</p>
	{:else}
		<ul>
			{#each data.errors as e (e.id)}
				<li class={e.level}>
					<details>
						<summary>
							<span class="lvl">{e.level === 'error' ? '✗' : '⚠'}</span>
							<span class="msg">{e.msg}</span>
							<span class="meta">{e.source}{e.route ? ` · ${e.route}` : ''}{e.status ? ` · ${e.status}` : ''}</span>
							<time>{time(e.ts)}</time>
						</summary>
						<pre>{pretty(e.detail)}</pre>
					</details>
				</li>
			{/each}
		</ul>
	{/if}
</main>

<style>
	a { color: #3b82f6; text-decoration: none; font-size: 0.9rem; }
	h1 { font-size: 1.3rem; margin: 0.5rem 0 0.25rem; }
	.muted { color: #7d8494; font-size: 0.85rem; margin: 0 0 1rem; }
	.empty { color: #4ade80; }
	ul { list-style: none; margin: 0; padding: 0; }
	li { background: #14171e; border: 1px solid #242a35; border-left: 3px solid #c98316; border-radius: 10px; margin: 0.4rem 0; }
	li.error { border-left-color: #dc3c43; }
	summary { display: flex; flex-wrap: wrap; gap: 0.25rem 0.6rem; align-items: baseline; padding: 0.55rem 0.75rem; cursor: pointer; font-size: 0.88rem; }
	.lvl { font-weight: 700; color: #c98316; }
	li.error .lvl { color: #ff8a8f; }
	.msg { font-weight: 600; font-family: ui-monospace, monospace; }
	.meta { color: #b4bac6; flex: 1 1 auto; overflow-wrap: anywhere; }
	time { color: #7d8494; font-variant-numeric: tabular-nums; font-size: 0.8rem; }
	pre { margin: 0; padding: 0.6rem 0.75rem; border-top: 1px solid #242a35; font-size: 0.78rem; color: #b4bac6; white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
