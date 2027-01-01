<script lang="ts">
	import './rhoe.css';
	import { onMount, type Snippet } from 'svelte';
	import { page } from '$app/state';
	import Atom from '@lucide/svelte/icons/orbit';
	import BookOpen from '@lucide/svelte/icons/book-open';
	import ChartSpline from '@lucide/svelte/icons/chart-spline';
	import Settings from '@lucide/svelte/icons/settings-2';
	import { makeUi, provideUi } from './msgs';
	import { queue } from './queue.svelte';

	let { user, lang, children }: { user: number; lang: 'pl' | 'en'; children: Snippet } = $props();
	const currentUi = $derived(makeUi(lang));
	const ui = () => currentUi;
	provideUi(ui);
	onMount(() => queue.start(user));
	const TABS = [
		{ href: '/', key: 'today', icon: Atom },
		{ href: '/diary', key: 'diary', icon: BookOpen },
		{ href: '/charts', key: 'insights', icon: ChartSpline },
		{ href: '/settings', key: 'settings', icon: Settings }
	] as const;
	const active = (href: string) => (href === '/' ? page.url.pathname === '/' : page.url.pathname.startsWith(href));
	let undoing = $state(false);
	async function undo() {
		const t = queue.toast;
		if (!t?.undo || undoing) return;
		undoing = true;
		try {
			await t.undo();
			queue.say({ text: ui().t.undone });
		} catch {
			queue.say({ text: ui().t.retryLater, bad: true });
		} finally {
			undoing = false;
		}
	}
</script>

{@render children()}

<div class="toast-at" role="status">
	{#key queue.toast}
		{#if queue.toast}
			<div class="rh-pane strip toast" class:bad={queue.toast.bad} style:--for="{queue.toastFor}ms">
				<span>{queue.toast.text}</span>
				{#if queue.toast.undo}<button class="rh-btn bare" onclick={undo} disabled={undoing}>{ui().t.undo}</button>{/if}
			</div>
		{/if}
	{/key}
</div>

<nav aria-label="FitDrift">
	{#each TABS as t (t.href)}
		<a href={t.href} aria-current={active(t.href) ? 'page' : undefined}><t.icon size={21} strokeWidth={1.6} /><span>{ui().t[t.key]}</span></a>
	{/each}
</nav>

<style>
	nav { position: fixed; inset: auto 0 0; z-index: 40; display: flex; justify-content: center; padding: 0.8rem 0.5rem env(safe-area-inset-bottom); background: linear-gradient(transparent, #050b0b 20%); }
	a { flex: 0 1 9rem; height: var(--tabbar-h); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0.25rem; color: var(--text-3); text-decoration: none; font-size: 0.72rem; letter-spacing: 0.04em; -webkit-tap-highlight-color: transparent; }
	a[aria-current] { color: var(--kcal); }
	.toast-at { position: fixed; inset: auto 0 calc(var(--tabbar-h) + env(safe-area-inset-bottom) + 0.5rem); z-index: 45; display: flex; justify-content: center; padding: 0 1rem; pointer-events: none; }
	.toast { display: flex; align-items: center; gap: 0.6rem; max-width: 100%; min-height: 48px; padding: 0 3rem 0 1rem; pointer-events: auto; font-family: var(--sentence); font-size: 1.05rem; }
	/* prawy koniec rozpływa się w tle, a dolna linia skraca się do zera razem z czasem komunikatu */
	:global(:root[data-theme='rhoe']) .toast.strip { box-shadow: none; }
	:global(:root[data-theme='rhoe']) .toast.strip::before { border-bottom: 0; mask: linear-gradient(90deg, #000 calc(100% - 4.5rem), transparent); }
	.toast::after { content: ''; position: absolute; inset: auto 0 0; height: 2px; background: linear-gradient(90deg, #ff1a2e calc(100% - 4.5rem), transparent); filter: drop-shadow(0 2px 5px #ff1428); transform-origin: left; animation: left var(--for) linear forwards; }
	@keyframes left { to { transform: scaleX(0); } }
	@media (prefers-reduced-motion: reduce) { .toast::after { animation: none; } }
	.toast span { padding: 0.5rem 0.6rem 0.5rem 0; }
	.toast .rh-btn { color: var(--kcal); }
	.bad { color: var(--bad-text); }
</style>
