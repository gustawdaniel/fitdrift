<script lang="ts">
	import LegalFooter from '../../lib/components/LegalFooter.svelte';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';

	let { data } = $props();
	const op = $derived(data.operator);
	const LEGAL_UPDATED = '1 stycznia 2027';
</script>

<svelte:head>
	<title>FitDrift — Polityka prywatności</title>
</svelte:head>

<main class="legal">
	<a class="back" href={data.user ? '/settings' : '/login'}><ChevronLeft size={16} />FitDrift</a>
	<h1>Polityka prywatności</h1>
	<p class="updated">Obowiązuje od {LEGAL_UPDATED}</p>

	<h2>1. Administrator</h2>
	<p>
		Administratorem danych osobowych w aplikacji FitDrift jest {op.name}. Kontakt w sprawach danych:
		<a href="mailto:{op.email}">{op.email}</a>.
	</p>

	<h2>2. Jakie dane przetwarzamy</h2>
	<ul>
		<li><strong>Dane konta Google:</strong> identyfikator konta, adres e-mail, imię i nazwisko, adres zdjęcia profilowego. Nie otrzymujemy Twojego hasła.</li>
		<li><strong>Dane, które wpisujesz:</strong> posiłki (nazwa, ilość, kalorie, makroskładniki), pomiary wagi, cele żywieniowe, płeć, data urodzenia i wzrost.</li>
		<li><strong>Zdjęcia posiłków i opisy</strong> przesyłane do rozpoznania. Zdjęcia (pomniejszone do ok. 1024 px) przechowujemy jako prywatne pliki, dostępne tylko dla aplikacji — razem z wynikiem rozpoznania (nazwa, wartości odżywcze).</li>
		<li><strong>Nagrania głosu</strong>, gdy dyktujesz posiłek lub poprawkę. Służą tylko do rozpoznania; po udanym zapisie posiłku usuwamy nagranie z kolejki.</li>
		<li><strong>Zapamiętane produkty:</strong> Twoja nazwa i wybrany produkt. Możesz je zmienić lub usunąć w Ustawieniach.</li>
		<li><strong>Google Fit (opcjonalnie):</strong> jeśli sam połączysz konto w Ustawieniach, aplikacja odczytuje wybrane przez Ciebie dane zdrowotne i aktywności (waga, wzrost, % tkanki tłuszczowej, kroki, dystans, prędkość, rodzaj i czas aktywności, spalone kalorie, tętno, ciśnienie, saturacja, temperatura, sen, treningi, żywienie — jeśli są na Twoim koncie, także z poprzednich lat; bez śladów GPS) i przechowuje token OAuth potrzebny do ich synchronizacji. Połączenie możesz w każdej chwili odłączyć w Ustawieniach.</li>
		<li><strong>Tokeny API</strong> do podłączenia agenta AI — przechowujemy tylko ich skrót (hash), nazwę i datę ostatniego użycia.</li>
		<li><strong>Dane techniczne:</strong> ciasteczko sesji, logi błędów (adres podstrony, kod błędu, typ przeglądarki, identyfikator konta).</li>
	</ul>
	<p>
		Dane o żywieniu i masie ciała mogą być danymi dotyczącymi zdrowia (art. 9 RODO). Przetwarzamy je wyłącznie na
		podstawie Twojej wyraźnej zgody, wyrażanej przy logowaniu, i wyłącznie po to, by pokazywać je Tobie.
	</p>

	<h2>3. Cele i podstawy prawne</h2>
	<ul>
		<li>Prowadzenie konta i działanie aplikacji — art. 6 ust. 1 lit. b RODO (wykonanie umowy, czyli Regulaminu).</li>
		<li>Dane o żywieniu i wadze — art. 9 ust. 2 lit. a RODO (wyraźna zgoda).</li>
		<li>Bezpieczeństwo i diagnozowanie błędów — art. 6 ust. 1 lit. f RODO (prawnie uzasadniony interes).</li>
	</ul>

	<h2>4. Odbiorcy danych</h2>
	<ul>
		<li><strong>Google</strong> — logowanie (Google Sign-In) oraz rozpoznawanie posiłków ze zdjęć, opisów i nagrań (Gemini API). Do Gemini trafia zdjęcie, opis lub nagranie, a przy poprawianiu słowami także składniki tego posiłku i Twoje zapamiętane produkty, bez danych konta.</li>
		<li><strong>Open Food Facts</strong> — przy skanowaniu kodu kreskowego lub wyszukiwaniu produktu wysyłany jest sam kod albo wpisana fraza, bez danych konta.</li>
		<li><strong>DigitalOcean</strong> — przechowywanie zdjęć posiłków (DigitalOcean Spaces, centrum danych we Frankfurcie, UE; pliki prywatne).</li>
		<li>Dostawca serwera, na którym działa aplikacja.</li>
		<li><strong>Agent AI, którego sam podłączysz</strong> (np. Claude, Cursor) osobistym tokenem z Ustawień — na Twoje polecenie odczytuje i zapisuje Twoje wpisy, a odczytane dane trafiają do dostawcy tego agenta na jego zasadach. Token możesz w każdej chwili unieważnić.</li>
	</ul>
	<p>Nie sprzedajemy danych, nie wyświetlamy reklam i nie używamy narzędzi śledzących ani analitycznych.</p>

	<h2>5. Przekazywanie poza EOG</h2>
	<p>
		Google może przetwarzać dane poza Europejskim Obszarem Gospodarczym, w tym w USA, na podstawie standardowych
		klauzul umownych lub decyzji o adekwatności (EU-US Data Privacy Framework).
	</p>

	<h2>6. Jak długo przechowujemy dane</h2>
	<p>
		Dane konta, wpisy i zdjęcia posiłków — do czasu usunięcia konta. Sesja logowania wygasa po 30 dniach nieaktywności. Logi błędów
		są nadpisywane na bieżąco (przechowujemy ostatnie 2000 wpisów).
	</p>

	<h2>7. Twoje prawa</h2>
	<p>
		Masz prawo dostępu do danych, ich sprostowania, usunięcia, ograniczenia przetwarzania, przenoszenia oraz
		sprzeciwu. Zgodę możesz w każdej chwili wycofać — najprościej usuwając konto w <em>Ustawieniach</em>, co
		natychmiast kasuje wszystkie Twoje wpisy i zdjęcia. Wycofanie zgody nie wpływa na zgodność z prawem wcześniejszego
		przetwarzania. W pozostałych sprawach napisz na <a href="mailto:{op.email}">{op.email}</a>. Przysługuje Ci też
		skarga do Prezesa Urzędu Ochrony Danych Osobowych (ul. Stawki 2, 00-193 Warszawa).
	</p>

	<h2>8. Ciasteczka</h2>
	<p>
		Używamy wyłącznie niezbędnych ciasteczek: sesji logowania (<code>fd_session</code>) i krótkotrwałego ciasteczka
		zabezpieczającego proces logowania (<code>fd_oauth</code>, 10 minut). Nie wymagają one zgody.
	</p>

	<h2>9. Zmiany</h2>
	<p>O istotnych zmianach tej polityki poinformujemy w aplikacji.</p>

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
	code { font-size: 0.85em; background: var(--surface-2); padding: 0.05rem 0.3rem; border-radius: 4px; }
</style>
