<script lang="ts">
	import '../app.css';
	import '../lib/rhoe/rhoe.css';
	import favicon from '#lib/assets/favicon.svg';
	import type { LayoutProps } from './$types';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { makeUi, provideUi } from '../lib/rhoe/msgs';
	import RhoeShell from '../lib/rhoe/Shell.svelte';
	import { installGlobalErrorReporting } from '../lib/report';
	import NotebookPen from '@lucide/svelte/icons/notebook-pen';
	import ChartColumn from '@lucide/svelte/icons/chart-column';
	import Settings from '@lucide/svelte/icons/settings';

	let { children, data }: LayoutProps = $props();

	const ui = $derived(makeUi(data.lang));
	provideUi(() => ui);

	onMount(() => {
		if (data.user) installGlobalErrorReporting();
	});

	const TABS = [
		{ href: '/', label: 'Dziennik', icon: NotebookPen },
		{ href: '/charts', label: 'Wykresy', icon: ChartColumn },
		{ href: '/settings', label: 'Ustawienia', icon: Settings }
	];
	const active = (href: string) =>
		href === '/' ? page.url.pathname === '/' : page.url.pathname.startsWith(href);
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

{#if data.user && data.theme === 'rhoe'}
	<RhoeShell user={data.user.id}>{@render children()}</RhoeShell>
{:else}
	{@render children()}
{/if}

{#if data.user && data.theme !== 'rhoe'}
	<nav class="tabbar" aria-label="Sekcje">
		{#each TABS as t (t.href)}
			<a href={t.href} class:active={active(t.href)} aria-current={active(t.href) ? 'page' : undefined}>
				<t.icon size={22} strokeWidth={active(t.href) ? 2.4 : 2} />
				<span>{t.label}</span>
			</a>
		{/each}
	</nav>
{/if}

<style>
	.tabbar {
		position: fixed; left: 0; right: 0; bottom: 0; z-index: 50;
		display: flex; justify-content: center;
		padding: 0 0.5rem env(safe-area-inset-bottom);
		background: color-mix(in srgb, var(--surface) 88%, transparent);
		backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px);
		border-top: 1px solid var(--border);
	}
	a {
		flex: 0 1 8rem; height: var(--tabbar-h);
		display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0.2rem;
		color: var(--text-3); text-decoration: none; font-size: 0.7rem; font-weight: 500;
		-webkit-tap-highlight-color: transparent;
	}
	a:hover { color: var(--text-2); }
	a.active { color: var(--text-1); font-weight: 650; }
	a.active :global(svg) { color: var(--neutral); }
</style>
