<script lang="ts">
	import LegalFooter from '../../lib/components/LegalFooter.svelte';
	import Salad from '@lucide/svelte/icons/salad';
	import Camera from '@lucide/svelte/icons/camera';
	import Target from '@lucide/svelte/icons/target';
	import ChartColumn from '@lucide/svelte/icons/chart-column';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';

	let { data } = $props();
	const href = $derived(data.next ? `/auth/google?next=${encodeURIComponent(data.next)}` : '/auth/google');
</script>

<svelte:head>
	<title>FitDrift — Zaloguj się</title>
</svelte:head>

<main>
	<div class="brand">
		<span class="logo big"><Salad size={30} strokeWidth={2.25} /></span>
		<h1>FitDrift</h1>
		<p class="tagline">Kalorie i makro bez liczenia na piechotę.</p>
	</div>

	<ul class="perks">
		<li><span class="ic"><Camera size={18} /></span>Zdjęcie posiłku → kalorie i makro</li>
		<li><span class="ic"><Target size={18} /></span>Cele: limit kcal, białko, węgle, tłuszcz</li>
		<li><span class="ic"><ChartColumn size={18} /></span>Wykresy dzień po dniu i waga</li>
	</ul>

	{#if data.error}
		<p class="toast bad"><TriangleAlert size={16} />{data.error}</p>
	{/if}

	<a class="google" {href} data-sveltekit-reload>
		<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
			<path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
			<path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
			<path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
			<path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
		</svg>
		Zaloguj się przez Google
	</a>

	<p class="consent">
		Logując się, akceptujesz <a href="/terms">Regulamin</a> i <a href="/privacy">Politykę prywatności</a> oraz zgadzasz
		się na przetwarzanie danych o żywieniu i wadze, które wpiszesz.
	</p>

	<LegalFooter />
</main>

<style>
	main { min-height: calc(100dvh - 3rem); display: flex; flex-direction: column; justify-content: center; max-width: 360px; margin: 0 auto; gap: 1.25rem; }
	.brand { text-align: center; display: flex; flex-direction: column; align-items: center; gap: 0.5rem; }
	.logo.big { width: 4rem; height: 4rem; border-radius: 20px; }
	h1 { margin: 0.25rem 0 0; font-size: 1.8rem; letter-spacing: -0.02em; }
	.tagline { margin: 0; color: var(--text-2); }
	.perks { list-style: none; margin: 0.5rem 0; padding: 1rem; display: flex; flex-direction: column; gap: 0.75rem; background: var(--surface); border: 1px solid var(--border); border-radius: 20px; }
	.perks li { display: flex; align-items: center; gap: 0.7rem; font-size: 0.92rem; color: var(--text-2); }
	.ic { width: 2rem; height: 2rem; border-radius: 50%; display: grid; place-items: center; background: var(--surface-2); color: var(--text-1); flex: none; }
	.google { display: flex; align-items: center; justify-content: center; gap: 0.75rem; height: 3rem; border-radius: 999px; background: #fff; color: #1f1f1f; font-weight: 600; font-size: 0.98rem; text-decoration: none; transition: transform 0.1s, box-shadow 0.15s; }
	.google:hover { box-shadow: 0 0 0 3px color-mix(in srgb, var(--neutral) 45%, transparent); }
	.google:active { transform: scale(0.98); }
	.consent { margin: 0; text-align: center; font-size: 0.78rem; line-height: 1.5; color: var(--text-3); }
	.consent a { color: var(--text-2); }
	.toast { margin: 0; }
</style>
