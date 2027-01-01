<script lang="ts">
	import { onMount, type Snippet } from 'svelte';
	import { pushState } from '$app/navigation';
	import X from '@lucide/svelte/icons/x';
	import { useUi } from './msgs';

	let { title, onClose, children, foot, centered = false }: { title: string; onClose: () => void; children: Snippet; foot?: Snippet; /** okienko na środku ekranu zamiast arkusza przy dole */ centered?: boolean } = $props();
	const ui = useUi();
	let dialog: HTMLDialogElement;
	// showModal daje pułapkę fokusu i Esc, a wpis w historii sprawia, że Wstecz w telefonie zamyka arkusz, nie stronę
	onMount(() => {
		let inHistory = true;
		const back = () => {
			inHistory = false;
			onClose();
		};
		dialog.showModal();
		pushState('', {});
		window.addEventListener('popstate', back);
		return () => {
			window.removeEventListener('popstate', back);
			dialog.close();
			if (inHistory) history.back();
		};
	});
	const close = () => history.back();
</script>

<dialog bind:this={dialog} class:centered aria-label={title} oncancel={(e) => (e.preventDefault(), close())} onclick={(e) => e.target === dialog && close()}>
	<div class="rh-pane inner">
		<header>
			<h2>{title}</h2>
			<button class="rh-btn bare square" onclick={close} aria-label={ui().t.close}><X size={20} /></button>
		</header>
		<div class="body">{@render children()}</div>
		{#if foot}<footer>{@render foot()}</footer>{/if}
	</div>
</dialog>

<style>
	dialog { position: fixed; inset: auto 0 0; width: 100%; max-width: 680px; max-height: 92dvh; margin: 0 auto; padding: 0; border: 0; background: none; color: var(--text-1); overflow: visible; }
	dialog.centered { inset: 0; width: calc(100% - 2rem); max-width: 420px; height: fit-content; margin: auto; }
	dialog::backdrop { background: #020506a3; }
	.inner { display: flex; flex-direction: column; max-height: 92dvh; }
	/* pełne tło, żeby tekst spod okienka nie przebijał */
	:global(:root[data-theme='rhoe']) .inner::before { background-color: #0a0a0c; }
	:global(:root:not([data-theme='rhoe'])) .inner { background: var(--surface); border: 1px solid var(--border-strong); border-radius: 20px 20px 0 0; }
	:global(:root:not([data-theme='rhoe'])) .centered .inner { border-radius: 20px; }
	header { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; padding: 0.5rem 0.5rem 0 1.1rem; }
	h2 { margin: 0; font-size: 1.1rem; font-weight: 300; letter-spacing: 0.02em; overflow-wrap: anywhere; }
	:global(:root:not([data-theme='rhoe'])) h2 { font-weight: 650; }
	.body { overflow-y: auto; overscroll-behavior: contain; padding: 0.5rem 1.1rem 1.1rem; min-height: 0; }
	footer { padding: 0.75rem 1.1rem calc(0.75rem + env(safe-area-inset-bottom)); border-top: 1px solid var(--grid); }
	@media (prefers-reduced-motion: no-preference) {
		dialog[open] { animation: up 0.22s ease-out; }
		@keyframes up { from { transform: translateY(24px); opacity: 0; } }
	}
</style>
