<script lang="ts">
	import LegalFooter from '../../lib/components/LegalFooter.svelte';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';

	let { data } = $props();
	const op = $derived(data.operator);
	const LEGAL_UPDATED = '29 października 2026';
</script>

<svelte:head>
	<title>FitDrift — Regulamin</title>
</svelte:head>

<main class="legal">
	<a class="back" href={data.user ? '/settings' : '/login'}><ChevronLeft size={16} />FitDrift</a>
	<h1>Regulamin</h1>
	<p class="updated">Obowiązuje od {LEGAL_UPDATED}</p>

	<h2>1. Postanowienia ogólne</h2>
	<p>
		FitDrift to aplikacja internetowa do zapisywania posiłków, wagi i celów żywieniowych. Usługodawcą jest
		{op.name} (kontakt: <a href="mailto:{op.email}">{op.email}</a>). Korzystanie z aplikacji jest bezpłatne.
	</p>

	<h2>2. Konto</h2>
	<ul>
		<li>Do korzystania z aplikacji potrzebne jest konto Google. Logując się, zawierasz z usługodawcą umowę o świadczenie usługi na czas nieokreślony.</li>
		<li>Możesz w każdej chwili rozwiązać umowę, usuwając konto w Ustawieniach — wraz z nim usuwane są wszystkie Twoje dane.</li>
		<li>Usługodawca może zablokować konto używane niezgodnie z Regulaminem lub prawem, w szczególności do nadmiernego obciążania usługi.</li>
	</ul>

	<h2>3. Charakter informacji</h2>
	<p>
		<strong>FitDrift nie jest wyrobem medycznym i nie udziela porad medycznych ani dietetycznych.</strong> Wartości
		odżywcze ze zdjęć i opisów są szacowane automatycznie przez model sztucznej inteligencji i mogą być błędne.
		Propozycje celów (np. zapotrzebowanie kaloryczne) mają charakter orientacyjny. Przed zmianą diety, szczególnie
		przy chorobach, w ciąży lub przy zaburzeniach odżywiania, skonsultuj się z lekarzem lub dietetykiem.
	</p>

	<h2>4. Zasady korzystania</h2>
	<ul>
		<li>Nie przesyłaj zdjęć przedstawiających inne osoby ani treści niezgodnych z prawem.</li>
		<li>Nie próbuj uzyskać dostępu do cudzych danych ani zakłócać działania aplikacji.</li>
	</ul>

	<h2>5. Dostępność i odpowiedzialność</h2>
	<p>
		Aplikacja jest udostępniana w obecnej postaci, bez gwarancji nieprzerwanego działania. Usługodawca dokłada
		starań o bezpieczeństwo danych, ale zalecamy nie traktować aplikacji jako jedynego miejsca przechowywania
		ważnych informacji. Odpowiedzialność usługodawcy wobec konsumentów nie jest wyłączona w zakresie, w jakim
		wynika to z bezwzględnie obowiązujących przepisów.
	</p>

	<h2>6. Reklamacje</h2>
	<p>
		Uwagi i reklamacje zgłaszaj na <a href="mailto:{op.email}">{op.email}</a>. Odpowiemy w ciągu 14 dni.
	</p>

	<h2>7. Dane osobowe</h2>
	<p>Zasady przetwarzania danych opisuje <a href="/privacy">Polityka prywatności</a>.</p>

	<h2>8. Zmiany Regulaminu</h2>
	<p>
		O zmianach poinformujemy w aplikacji z co najmniej 14-dniowym wyprzedzeniem. Jeśli się nie zgadzasz, możesz
		usunąć konto. W sprawach nieuregulowanych stosuje się prawo polskie.
	</p>

	<LegalFooter />
</main>

<style>
	.legal { line-height: 1.6; color: var(--text-2); font-size: 0.94rem; }
	.back { display: inline-flex; align-items: center; gap: 0.2rem; color: var(--text-3); text-decoration: none; font-size: 0.88rem; }
	h1 { color: var(--text-1); font-size: 1.5rem; margin: 1rem 0 0.25rem; letter-spacing: -0.01em; }
	h2 { color: var(--text-1); font-size: 1.02rem; margin: 1.6rem 0 0.4rem; }
	.updated { margin: 0; color: var(--text-3); font-size: 0.82rem; }
	p { margin: 0.4rem 0; }
	ul { padding-left: 1.2rem; margin: 0.4rem 0; }
	li { margin: 0.3rem 0; }
	strong { color: var(--text-1); font-weight: 600; }
	a { color: var(--neutral); }
</style>
