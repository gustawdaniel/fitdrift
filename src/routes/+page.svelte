<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { onDestroy, onMount } from 'svelte';
	import type { FoodEstimate, Per100 } from '../lib/types';
	import BarcodeScanner from '../lib/components/BarcodeScanner.svelte';
	import { reportError } from '../lib/report';
	import { readJson } from '../lib/http';
	import { NUTRIENT_KEYS, scaleNutrients, type Nutrients } from '../lib/nutrients';
	import NutrientPanel from '../lib/components/NutrientPanel.svelte';
	import Microscope from '@lucide/svelte/icons/microscope';
	import CalorieRing from '../lib/components/CalorieRing.svelte';
	import MacroTile from '../lib/components/MacroTile.svelte';
	import MacroBar from '../lib/components/MacroBar.svelte';
	import EntryDetail from '../lib/components/EntryDetail.svelte';
	import Salad from '../lib/components/LogoIcon.svelte';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import CalendarDays from '@lucide/svelte/icons/calendar-days';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import CircleX from '@lucide/svelte/icons/circle-x';
	import Scale from '@lucide/svelte/icons/scale';
	import Target from '@lucide/svelte/icons/target';
	import Plus from '@lucide/svelte/icons/plus';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Camera from '@lucide/svelte/icons/camera';
	import ImageIcon from '@lucide/svelte/icons/image';
	import ScanBarcode from '@lucide/svelte/icons/scan-barcode';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import Search from '@lucide/svelte/icons/search';
	import Flame from '../lib/components/KcalIcon.svelte';
	import Beef from '@lucide/svelte/icons/beef';
	import Wheat from '@lucide/svelte/icons/wheat';
	import Droplet from '@lucide/svelte/icons/droplet';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import X from '@lucide/svelte/icons/x';
	import Check from '@lucide/svelte/icons/check';
	import Utensils from '@lucide/svelte/icons/utensils';
	import ChartLine from '@lucide/svelte/icons/chart-line';
	import DayCourse from '../lib/components/DayCourse.svelte';
	import { minutes } from '../lib/dayCourse';
	import SourceIcon from '../lib/components/SourceIcon.svelte';

	let { data } = $props();

	let text = $state('');
	let busy = $state(false);
	let error = $state('');
	let saved = $state('');
	let estimate = $state<FoodEstimate | null>(null);
	let barcodeBusy = $state(false);
	let scanning = $state(false);
	let per100 = $state<Per100 | null>(null);
	// ilość w wybranej jednostce: unitIdx = -1 → gramy, inaczej indeks w estimate.portions
	let amount = $state<number | null>(null);
	let unitIdx = $state(-1);
	const unitPortion = $derived(unitIdx >= 0 ? (estimate?.portions?.[unitIdx] ?? null) : null);
	const portion = $derived(
		amount == null || amount <= 0 ? null : unitPortion ? Math.round(amount * unitPortion.grams) : amount
	);
	let query = $state('');
	let searching = $state(false);
	let searchResults = $state<Array<{ food: FoodEstimate; per100: Per100 | null }> | null>(null);
	let searchTimer: ReturnType<typeof setTimeout> | null = null;
	let photoBusy = $state(false);
	// auto-akcept: zdjęcie idzie do kolejki serwera, wpis zapisuje się sam — bez czekania ~40 s
	let autoAccept = $state(false);
	type Pending = { id: number; status: 'queued' | 'processing' | 'done' | 'error'; log_id: number | null; error: string | null; text: string };
	let pending = $state<Pending[]>([]);
	let pendingTimer: ReturnType<typeof setInterval> | null = null;
	let photoPreview = $state<string | null>(null);
	let photoKey = $state<string | null>(null);
	let cameraInput = $state<HTMLInputElement | null>(null);
	let galleryInput = $state<HTMLInputElement | null>(null);
	let openEntry = $state<number | null>(null);
	let estimateSource = $state<'text' | 'photo' | 'barcode' | 'search'>('text');
	let weightInput = $state<number | null>(null);

	const computed = $derived.by(() => {
		if (!estimate) return null;
		const g = portion != null && portion > 0 ? portion : (estimate.quantity ?? 100);
		if (per100) {
			const s = (v: number | null): number | null =>
				v == null ? null : Math.round((v * g) / 10) / 10;
			return {
				calories: per100.kcal == null ? null : Math.round((per100.kcal * g) / 100),
				protein_g: s(per100.protein),
				fat_g: s(per100.fat),
				carbs_g: s(per100.carbs),
				nutrients: scaleNutrients(per100.nutrients, g / 100)
			};
		}
		const base = estimate.quantity && estimate.quantity > 0 ? estimate.quantity : 100;
		const k = g / base;
		const s = (v: number | null): number | null =>
			v == null ? null : Math.round(v * k * 10) / 10;
		return {
			calories: estimate.calories == null ? null : Math.round(estimate.calories * k),
			protein_g: s(estimate.protein_g),
			fat_g: s(estimate.fat_g),
			carbs_g: s(estimate.carbs_g),
			nutrients: scaleNutrients(estimate.nutrients, k)
		};
	});

	const totals = $derived.by(() => {
		const t = { kcal: 0, protein: 0, fat: 0, carbs: 0 };
		for (const e of data.entries) {
			t.kcal += e.calories ?? 0;
			t.protein += e.protein ?? 0;
			t.fat += e.fat ?? 0;
			t.carbs += e.carbs ?? 0;
		}
		return t;
	});
	// suma składników szczegółowych dnia; coverage = ile wpisów ma jakiekolwiek dane szczegółowe
	const dayNutrients = $derived.by(() => {
		const values: Nutrients = {};
		let withData = 0;
		for (const e of data.entries) {
			let any = false;
			for (const k of NUTRIENT_KEYS) {
				const v = e[k];
				if (v == null) continue;
				values[k] = (values[k] ?? 0) + v;
				any = true;
			}
			if (any) withData++;
		}
		return { values: scaleNutrients(values, 1), coverage: { with: withData, total: data.entries.length } };
	});
	const kcalMax = $derived(data.settings.budget_kcal);
	const proteinMin = $derived(data.settings.protein_min_g);

	// werdykt dnia: oba cele spełnione = sukces; dzień zakończony z niespełnionym celem = porażka
	const verdict = $derived.by(() => {
		if (data.entries.length === 0 || proteinMin == null) return null;
		const kcalOk = totals.kcal <= kcalMax;
		const protOk = totals.protein >= proteinMin;
		const { carbs_max_g: cMax, fat_max_g: fMax } = data.settings;
		const overMacros = [cMax != null && totals.carbs > cMax ? 'węgli' : null, fMax != null && totals.fat > fMax ? 'tłuszczu' : null].filter(Boolean);
		if (kcalOk && protOk && overMacros.length === 0) return { kind: 'good', text: 'Dzień na celu' };
		if (!kcalOk) return { kind: 'bad', text: 'Limit kalorii przekroczony' };
		if (overMacros.length) return { kind: 'bad', text: `Limit ${overMacros.join(' i ')} przekroczony` };
		if (!isToday) return { kind: 'bad', text: 'Za mało białka' };
		return null;
	});

	// Podgląd: jak posiłek z panelu wpłynie na cele dnia
	const after = $derived.by(() => {
		if (!computed) return null;
		const kcal = totals.kcal + (computed.calories ?? 0);
		const protein = totals.protein + (computed.protein_g ?? 0);
		const carbs = totals.carbs + (computed.carbs_g ?? 0);
		const fat = totals.fat + (computed.fat_g ?? 0);
		const density =
			computed.calories && computed.protein_g != null ? (computed.protein_g / computed.calories) * 100 : null;
		return { kcal, protein, carbs, fat, density };
	});
	// stan celów po dodaniu posiłku — kolorowe chipy zamiast zdania
	const afterChips = $derived.by(() => {
		if (!after) return [];
		const st = (v: number, t: number, kind: 'min' | 'max') =>
			kind === 'max' ? (v > t ? 'bad' : 'good') : v >= t ? 'good' : 'neutral';
		const out: { key: string; icon: typeof Flame; value: number; target: number; state: string }[] = [
			{ key: 'kcal', icon: Flame, value: after.kcal, target: kcalMax, state: st(after.kcal, kcalMax, 'max') }
		];
		if (proteinMin != null) out.push({ key: 'protein', icon: Beef, value: after.protein, target: proteinMin, state: st(after.protein, proteinMin, 'min') });
		const { carbs_max_g: c, fat_max_g: f } = data.settings;
		if (c != null) out.push({ key: 'carbs', icon: Wheat, value: after.carbs, target: c, state: st(after.carbs, c, 'max') });
		if (f != null) out.push({ key: 'fat', icon: Droplet, value: after.fat, target: f, state: st(after.fat, f, 'max') });
		return out;
	});

	function parseMeta(e: { meta: string | null }): { source?: string; confidence?: string } {
		try {
			return e.meta ? JSON.parse(e.meta) : {};
		} catch {
			return {};
		}
	}
	const isToday = $derived(data.day === data.today);
	const dayWeight = $derived(data.dayWeight);
	const lastWeight = $derived(data.lastWeight);

	/** Pokazuje błąd użytkownikowi i wysyła go do /api/log (podgląd na /errors). */
	function fail(e: unknown, show = true): string {
		const message = e instanceof Error ? e.message : String(e);
		reportError(message, { kind: 'action', stack: e instanceof Error ? e.stack : undefined });
		if (show) error = message;
		return message;
	}

	function fmt(n: number | null | undefined): string {
		return n == null ? '—' : Math.round(n).toLocaleString('pl-PL');
	}

	function addDays(date: string, n: number): string {
		const [y, m, d] = date.split('-').map(Number);
		return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
	}

	function dayLabel(date: string): string {
		if (date === data.today) return 'Dziś';
		if (date === addDays(data.today, -1)) return 'Wczoraj';
		return new Date(`${date}T12:00:00`).toLocaleDateString('pl-PL', {
			weekday: 'long',
			day: 'numeric',
			month: 'long'
		});
	}

	function selectDay(date: string) {
		openEntry = null;
		goto(date === data.today ? '?' : `?d=${date}`, { reset: false });
	}

	function setEstimate(food: FoodEstimate, p100: Per100 | null, source: typeof estimateSource) {
		estimateSource = source;
		photoKey = null;
		estimate = food;
		per100 = p100;
		const piece = food.portions?.findIndex((p) => p.piece) ?? -1;
		unitIdx = piece;
		amount = piece >= 0 ? 1 : (food.quantity ?? 100);
	}

	function changeUnit(idx: number) {
		// zachowaj gramaturę przy przejściu na gramy, przy przejściu na porcję zacznij od 1
		if (idx < 0) amount = portion ?? 100;
		else amount = 1;
		unitIdx = idx;
	}

	async function runEstimate() {
		busy = true;
		error = '';
		saved = '';
		estimate = null;
		try {
			const res = await fetch('/api/food/estimate', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ text })
			});
			const d = await readJson(res, 'Błąd estymacji');
			setEstimate(d.food as FoodEstimate, null, 'text');
		} catch (e) {
			fail(e);
		} finally {
			busy = false;
		}
	}

	// Zmniejsza zdjęcie z aparatu do max 1024 px (JPEG) — wystarcza Gemini, a request jest mały.
	async function shrinkImage(file: File): Promise<{ data: string; mimeType: string }> {
		try {
			const bmp = await createImageBitmap(file);
			const scale = Math.min(1, 1024 / Math.max(bmp.width, bmp.height));
			const canvas = document.createElement('canvas');
			canvas.width = Math.round(bmp.width * scale);
			canvas.height = Math.round(bmp.height * scale);
			canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
			bmp.close();
			const url = canvas.toDataURL('image/jpeg', 0.85);
			return { data: url.slice(url.indexOf(',') + 1), mimeType: 'image/jpeg' };
		} catch {
			// przeglądarka nie dekoduje formatu (np. HEIC) — wysyłamy oryginał
			const buf = new Uint8Array(await file.arrayBuffer());
			let bin = '';
			for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
			return { data: btoa(bin), mimeType: file.type || 'image/jpeg' };
		}
	}

	function refreshPending(announce = false) {
		return fetch('/api/food/pending')
			.then((r) => (r.ok ? r.json() : { pending: [] }))
			.then(async (d: { pending: Pending[] }) => {
				const before = pending;
				pending = d.pending;
				const finished = pending.find(
					(p) => p.status === 'done' && !before.some((b) => b.id === p.id && b.status === 'done')
				);
				if (finished) {
					saved = 'Zapisano posiłek z kolejki';
					await invalidateAll();
				}
				if (announce && !pending.some((p) => p.status === 'queued' || p.status === 'processing') && pendingTimer) {
					clearInterval(pendingTimer);
					pendingTimer = null;
				}
			})
			.catch(() => {});
	}

	function startPolling() {
		if (pendingTimer) return;
		pendingTimer = setInterval(() => refreshPending(true), 5000);
	}

	async function cancelPending(id: number) {
		try {
			await fetch(`/api/food/pending?id=${id}`, { method: 'DELETE' });
		} finally {
			await refreshPending();
		}
	}

	onMount(() => {
		autoAccept = localStorage.getItem('fd.autoAccept') === '1';
		void refreshPending();
		return () => {
			if (pendingTimer) clearInterval(pendingTimer);
		};
	});

	async function runPhoto(file: File) {
		photoBusy = true;
		error = '';
		saved = '';
		estimate = null;
		if (photoPreview) URL.revokeObjectURL(photoPreview);
		photoPreview = URL.createObjectURL(file);
		try {
			const image = await shrinkImage(file);
			const res = await fetch('/api/food/estimate', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(autoAccept ? { text, image, auto_accept: true } : { text, image })
			});
			if (res.status === 202) {
				// kolejka: nie czekamy — obrazek i opis są już na serwerze
				if (photoPreview) URL.revokeObjectURL(photoPreview);
				photoPreview = null;
				saved = 'W kolejce — zapiszę ten posiłek automatycznie';
				text = '';
				await refreshPending();
				startPolling();
				return;
			}
			const d = await readJson(res, 'Błąd rozpoznawania zdjęcia');
			setEstimate(d.food as FoodEstimate, null, 'photo');
			photoKey = (d.photo_key as string | null) ?? null;
		} catch (e) {
			fail(e);
		} finally {
			photoBusy = false;
			if (cameraInput) cameraInput.value = '';
			if (galleryInput) galleryInput.value = '';
		}
	}

	function onPhotoChange(e: Event) {
		const file = (e.currentTarget as HTMLInputElement).files?.[0];
		if (file) runPhoto(file);
	}

	function cancelEstimate() {
		estimate = null;
		per100 = null;
		amount = null;
		unitIdx = -1;
		photoKey = null;
		if (photoPreview) URL.revokeObjectURL(photoPreview);
		photoPreview = null;
	}

	/** Szczegóły zapisywane z wpisem; składniki AI skalowane do wybranej porcji. */
	function entryMeta() {
		if (!estimate) return null;
		const k = estimate.quantity && portion ? portion / estimate.quantity : 1;
		const r1 = (v: number) => Math.round(v * k * 10) / 10;
		return {
			source: estimateSource,
			items: estimate.items?.map((it) => ({
				...it,
				grams: r1(it.grams),
				calories: r1(it.calories),
				protein_g: r1(it.protein_g),
				fat_g: r1(it.fat_g),
				carbs_g: r1(it.carbs_g)
			})),
			note: estimate.note,
			confidence: estimate.confidence,
			photo_key: photoKey ?? undefined,
			portion: unitPortion ? { label: unitPortion.label, grams: unitPortion.grams } : undefined
		};
	}

	async function save() {
		if (!estimate || !computed) return;
		error = '';
		saved = '';
		try {
			const res = await fetch('/api/logs', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					date: data.day,
					name: estimate.name,
					quantity: unitPortion ? amount : portion,
					units: unitPortion ? `${unitPortion.label} (${portion} g)` : (estimate.unit ?? 'g'),
					calories: computed.calories,
					protein_g: computed.protein_g,
					fat_g: computed.fat_g,
					carbs_g: computed.carbs_g,
					nutrients: computed.nutrients,
					meta: entryMeta()
				})
			});
			const d = await readJson(res, 'Błąd zapisu');
			saved = `${estimate.name} · ${fmt(computed.calories)} kcal`;
			cancelEstimate();
			text = '';
			await invalidateAll();
		} catch (e) {
			fail(e);
		}
	}

	async function runBarcode(code: string) {
		barcodeBusy = true;
		error = '';
		saved = '';
		estimate = null;
		try {
			const res = await fetch('/api/food/barcode', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ barcode: code })
			});
			const d = await readJson(res, 'Błąd skanowania');
			setEstimate(d.food as FoodEstimate, (d.per100 as Per100 | null) ?? null, 'barcode');
		} catch (e) {
			fail(e);
		} finally {
			barcodeBusy = false;
		}
	}

	async function onScan(code: string) {
		scanning = false;
		await runBarcode(code);
	}

	function onSearchInput() {
		if (searchTimer) clearTimeout(searchTimer);
		const q = query.trim();
		if (q.length < 2) {
			searchResults = null;
			return;
		}
		searchTimer = setTimeout(() => runSearch(q), 300);
	}

	async function runSearch(q: string) {
		searching = true;
		try {
			const res = await fetch('/api/food/search', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ query: q })
			});
			const d = await readJson(res, 'Błąd wyszukiwania');
			searchResults = d.results as Array<{ food: FoodEstimate; per100: Per100 | null }>;
		} catch (e) {
			fail(e);
		} finally {
			searching = false;
		}
	}

	function pickResult(r: { food: FoodEstimate; per100: Per100 | null }) {
		setEstimate(r.food, r.per100, 'search');
		searchResults = null;
		query = '';
	}

	async function saveWeight() {
		if (weightInput == null) return;
		error = '';
		try {
			const res = await fetch('/api/weights', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ date: data.day, weight: weightInput })
			});
			const d = await readJson(res, 'Błąd zapisu wagi');
			weightInput = null;
			await invalidateAll();
		} catch (e) {
			fail(e);
		}
	}

</script>

<svelte:head>
	<title>FitDrift — Żywienie & Waga</title>
</svelte:head>

{#if data.todayView}
	{@const TodayView = data.todayView}
	<TodayView {data} />
{:else}
{#if scanning}
	<BarcodeScanner onScan={onScan} onClose={() => (scanning = false)} />
{/if}

<main>
	<header class="page-head">
		<h1><span class="logo"><Salad size={18} strokeWidth={2.25} /></span>FitDrift</h1>
		<nav class="daynav" aria-label="Wybór dnia">
			<button class="nav-btn" onclick={() => selectDay(addDays(data.day, -1))} aria-label="Poprzedni dzień"><ChevronLeft size={18} /></button>
			<button class="dayname" onclick={() => selectDay(data.today)} disabled={isToday} title={isToday ? '' : 'Wróć do dziś'}>
				<CalendarDays size={15} />{dayLabel(data.day)}
			</button>
			<button class="nav-btn" onclick={() => selectDay(addDays(data.day, 1))} disabled={isToday} aria-label="Następny dzień"><ChevronRight size={18} /></button>
		</nav>
	</header>

	<section class="card hero">
		{#if verdict}
			<p class="verdict {verdict.kind}">
				{#if verdict.kind === 'good'}<CircleCheck size={16} strokeWidth={2.5} />{:else}<CircleX size={16} strokeWidth={2.5} />{/if}
				{verdict.text}
			</p>
		{/if}
		<CalorieRing kcal={totals.kcal} limit={kcalMax} protein={totals.protein} carbs={totals.carbs} fat={totals.fat} />
		<div class="tiles">
			<MacroTile name="Białko" macro="protein" value={totals.protein} target={proteinMin} kind="min" inProgress={isToday} />
			<MacroTile name="Węgle" macro="carbs" value={totals.carbs} target={data.settings.carbs_max_g} kind="max" />
			<MacroTile name="Tłuszcz" macro="fat" value={totals.fat} target={data.settings.fat_max_g} kind="max" />
		</div>
		{#if dayWeight != null || proteinMin == null || data.settings.carbs_max_g == null || data.settings.fat_max_g == null}
			<div class="hero-foot">
				{#if dayWeight != null}<span class="chip-stat"><Scale size={14} /><strong>{dayWeight.toLocaleString('pl-PL', { maximumFractionDigits: 1 })} kg</strong></span>{/if}
				{#if proteinMin == null || data.settings.carbs_max_g == null || data.settings.fat_max_g == null}
					<a class="chip-btn" href="/settings"><Target size={14} />Ustaw cele</a>
				{/if}
			</div>
		{/if}
	</section>

	{#if data.entries.length}
		<details class="card details-card" open>
			<summary class="card-title"><Microscope size={17} />Szczegóły<ChevronDown class="sum-chev" size={16} /></summary>
			<NutrientPanel values={dayNutrients.values} carbs={totals.carbs} fat={totals.fat} status inProgress={isToday} coverage={dayNutrients.coverage} />
		</details>
	{/if}

	<section class="card">
		<h2 class="card-title"><Plus size={18} strokeWidth={2.5} />Dodaj{isToday ? '' : ` · ${dayLabel(data.day)}`}</h2>
		<textarea
			bind:value={text}
			placeholder="Co zjadłeś? np. 2 jajka i kromka chleba"
			rows="2"
		></textarea>
		<div class="methods">
			<button class="method" onclick={runEstimate} disabled={busy || text.trim().length < 3} title="Oszacuj z opisu (AI)">
				{#if busy}<LoaderCircle class="spin" size={22} />{:else}<Sparkles size={22} />{/if}<span>Opis</span>
			</button>
			<button class="method" onclick={() => cameraInput?.click()} disabled={photoBusy} title="Zrób zdjęcie posiłku">
				{#if photoBusy}<LoaderCircle class="spin" size={22} />{:else}<Camera size={22} />{/if}<span>Aparat</span>
			</button>
			<button class="method" onclick={() => galleryInput?.click()} disabled={photoBusy} title="Wybierz zdjęcie z galerii">
				<ImageIcon size={22} /><span>Galeria</span>
			</button>
			<button class="method" onclick={() => (scanning = true)} title="Skanuj kod kreskowy">
				{#if barcodeBusy}<LoaderCircle class="spin" size={22} />{:else}<ScanBarcode size={22} />{/if}<span>Kod</span>
			</button>
			<!-- capture otwiera od razu aparat; bez capture system pokazuje galerię/pliki -->
			<input bind:this={cameraInput} type="file" accept="image/*" capture="environment" hidden onchange={onPhotoChange} />
			<input bind:this={galleryInput} type="file" accept="image/*" hidden onchange={onPhotoChange} />
		</div>
		<label class="auto-accept">
			<input
				type="checkbox"
				bind:checked={autoAccept}
				onchange={() => localStorage.setItem('fd.autoAccept', autoAccept ? '1' : '0')}
			/>
			<span>Auto-akcept ze zdjęcia — zapisz w tle (nie musisz czekać)</span>
		</label>
		{#if pending.some((p) => p.status !== 'done')}
			<ul class="pending">
				{#each pending.filter((p) => p.status !== 'done') as p (p.id)}
					<li class:done={p.status === 'done'} class:bad={p.status === 'error'}>
						{#if p.status === 'done'}
							<CircleCheck size={15} />
						{:else if p.status === 'error'}
							<TriangleAlert size={15} />
						{:else}
							<LoaderCircle class="spin" size={15} />
						{/if}
						<span class="p-text">{p.text || 'Zdjęcie posiłku'}</span>
						<span class="p-state">
							{p.status === 'queued' ? 'w kolejce' : p.status === 'processing' ? 'przetwarzam…' : p.status === 'done' ? 'zapisano' : (p.error ?? 'błąd')}
						</span>
						{#if p.status === 'queued' || p.status === 'error'}
							<button class="p-x" onclick={() => cancelPending(p.id)} title="Anuluj"><X size={14} /></button>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
		<label class="search">
			{#if searching}<LoaderCircle class="spin" size={18} />{:else}<Search size={18} />{/if}
			<input bind:value={query} oninput={onSearchInput} placeholder="Szukaj produktu…" aria-label="Szukaj produktu" />
		</label>
		{#if searchResults}
			<ul class="search-results">
				{#each searchResults as r, i (i)}
					<li>
						<button class="pick" onclick={() => pickResult(r)}>
							<span class="e-name">{r.food.name}</span>
							<span class="e-brand">{r.food.note ?? ''}</span>
							<span class="kcal100"><Flame size={13} />{r.per100?.kcal != null ? r.per100.kcal.toFixed(0) : '—'}<small>/100 g</small></span>
						</button>
					</li>
				{/each}
				{#if searchResults.length === 0}
					<li class="muted pad"><Search size={14} /> Brak wyników</li>
				{/if}
			</ul>
		{/if}

		{#if photoPreview}
			<img class="photo-preview" src={photoPreview} alt="Zdjęcie posiłku" />
		{/if}
		{#if error}
			<p class="toast bad"><TriangleAlert size={16} />{error}</p>
		{/if}
		{#if saved}
			<p class="toast good"><CircleCheck size={16} />{saved}</p>
		{/if}

		{#if estimate}
			<div class="result">
				<div class="result-head">
					<h3>{estimate.name}</h3>
					<SourceIcon source={estimateSource} confidence={estimate.confidence} />
				</div>
				{#if estimate.items && estimate.items.length > 1}
					<ul class="items">
						{#each estimate.items as it, i (i)}
							<li>
								<span class="it-name">{it.name}</span>
								<span class="muted">{fmt(it.grams)} g</span>
								<span class="it-kcal">{fmt(it.calories)}</span>
							</li>
						{/each}
					</ul>
				{/if}
				{#if estimate.note}<p class="muted small">{estimate.note}</p>{/if}
				{#if estimate.confidence === 'low'}
					<p class="toast bad"><TriangleAlert size={16} />Niepewne — popraw ilość albo dopisz opis</p>
				{/if}
				<div class="grams-row">
					<input
						class="portion"
						type="number"
						inputmode="decimal"
						min={unitPortion ? 0.25 : 1}
						step={unitPortion ? 0.5 : 1}
						aria-label="Ilość"
						bind:value={amount}
					/>
					{#if estimate.portions?.length}
						<select aria-label="Jednostka" value={unitIdx} onchange={(e) => changeUnit(Number(e.currentTarget.value))}>
							{#each estimate.portions as p, i (i)}
								<option value={i}>{p.label} ({fmt(p.grams)} g)</option>
							{/each}
							<option value={-1}>gramy</option>
						</select>
						{#if unitPortion && portion != null}<span class="muted">{fmt(portion)} g</span>{/if}
					{:else}
						<span class="muted">g</span>
					{/if}
				</div>
				<div class="est">
					<div class="est-kcal"><Flame size={18} /><strong>{computed?.calories?.toFixed(0) ?? '—'}</strong> kcal</div>
					<MacroBar protein={computed?.protein_g ?? null} carbs={computed?.carbs_g ?? null} fat={computed?.fat_g ?? null} labels height={8} />
				</div>
				{#if after}
					<div class="after" title="Stan dnia po dodaniu">
						<span class="after-label">po dodaniu</span>
						{#each afterChips as c (c.key)}
							<span class="after-chip {c.state}">
								<c.icon size={14} />
								<strong>{fmt(c.value)}</strong><small>/{fmt(c.target)}</small>
							</span>
						{/each}
					</div>
				{/if}
				<div class="result-actions">
					<button class="icon-btn" onclick={cancelEstimate} aria-label="Anuluj" title="Anuluj"><X size={18} /></button>
					<button class="primary add" onclick={save}><Check size={18} strokeWidth={2.5} />Dodaj</button>
				</div>
			</div>
		{/if}
	</section>

	<section class="card">
		<h2 class="card-title"><Utensils size={17} />Wpisy {#if data.entries.length}<span class="badge">{data.entries.length}</span>{/if}</h2>
		{#if data.entries.length}
			<div class="day-bar"><MacroBar protein={totals.protein} carbs={totals.carbs} fat={totals.fat} labels height={6} /></div>
		{/if}
		{#if data.entries.length === 0}
			<p class="empty"><Utensils size={28} strokeWidth={1.5} /><span>Pusto — dodaj pierwszy posiłek</span></p>
		{:else}
			<ul class="entries">
				{#each data.entries as e (e.id)}
					{@const m = parseMeta(e)}
					<li class:open={openEntry === e.id}>
						<button class="row" onclick={() => (openEntry = openEntry === e.id ? null : e.id)} aria-expanded={openEntry === e.id}>
							<SourceIcon source={m.source} confidence={m.confidence} />
							<div class="e-main">
								<span class="e-name">{e.name}</span>
								<span class="e-macro">
									{#if e.eaten_time}{e.eaten_time} · {/if}{#if e.quantity != null}{e.quantity.toLocaleString('pl-PL', { maximumFractionDigits: 2 })} {e.units ?? ''} · {/if}<b class="protein">B</b> {fmt(e.protein)} <b class="carbs">W</b> {fmt(e.carbs)} <b class="fat">T</b> {fmt(e.fat)}
								</span>
								<div class="e-bar"><MacroBar protein={e.protein} carbs={e.carbs} fat={e.fat} height={3} /></div>
							</div>
							<strong class="e-kcal">{fmt(e.calories)}<small>&nbsp;kcal</small></strong>
							<span class="chev" aria-hidden="true"><ChevronDown size={16} /></span>
						</button>
						{#if openEntry === e.id}
							<EntryDetail entry={e} goals={data.settings} onChanged={invalidateAll} onError={fail} />
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</section>

	{#if data.entries.some((e) => minutes(e.eaten_time) != null && (e.calories ?? 0) > 0)}
		{#key data.day}<DayCourse entries={data.entries} usual={data.usual} target={data.settings.budget_kcal} now={isToday} />{/key}
	{/if}

	<section class="card">
		<h2 class="card-title"><Scale size={17} />Waga</h2>
		<div class="weight-row">
			<label class="weight-input">
				<input
					type="number"
					inputmode="decimal"
					step="0.1"
					min="20"
					max="400"
					placeholder={dayWeight != null ? dayWeight.toFixed(1) : (lastWeight?.weight?.toFixed(1) ?? '—')}
					bind:value={weightInput}
					onkeydown={(e) => e.key === 'Enter' && saveWeight()}
					aria-label="Waga w kg"
				/>
				<span>kg</span>
			</label>
			<button class="icon-btn primary" onclick={saveWeight} disabled={weightInput == null} aria-label="Zapisz wagę" title="Zapisz wagę ({isToday ? 'dziś' : data.day})">
				<Check size={18} strokeWidth={2.5} />
			</button>
			{#if lastWeight}
				<a class="last-weight" href="/charts#weight" title="Ostatni pomiar — wykres wagi"><CalendarDays size={13} />{lastWeight.date.slice(8, 10)}.{lastWeight.date.slice(5, 7)} · {lastWeight.weight?.toLocaleString('pl-PL', { maximumFractionDigits: 1 })} kg<ChartLine size={13} /></a>
			{/if}
		</div>
	</section>

</main>
{/if}

<style>
	h3 { margin: 0; font-size: 1.05rem; }
	.badge { font-size: 0.72rem; font-weight: 600; background: var(--surface-2); color: var(--text-2); border-radius: 999px; padding: 0.1rem 0.5rem; }
	.small { font-size: 0.82rem; margin: 0.25rem 0; }

	.daynav { display: flex; align-items: center; gap: 0.1rem; background: var(--surface); border: 1px solid var(--border); border-radius: 999px; padding: 0.2rem; }
	.nav-btn { width: 2.1rem; height: 2.1rem; padding: 0; border-radius: 50%; background: none; border: none; color: var(--text-2); display: grid; place-items: center; }
	.nav-btn:hover:not(:disabled) { background: var(--surface-2); color: var(--text-1); }
	.dayname { display: inline-flex; align-items: center; gap: 0.4rem; min-width: 7rem; justify-content: center; font-weight: 600; padding: 0.35rem 0.6rem; color: var(--text-1); background: none; border: none; border-radius: 999px; }
	.dayname :global(svg) { color: var(--text-3); }
	.dayname:not(:disabled) { background: color-mix(in srgb, var(--neutral) 15%, transparent); }
	.dayname:disabled { opacity: 1; cursor: default; }
	.dayname::first-letter { text-transform: uppercase; }

	.hero { padding: 1.25rem 1rem 1rem; }
	.tiles { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0.5rem; margin-top: 0.75rem; }
	.hero-foot { display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; margin-top: 0.75rem; flex-wrap: wrap; }
	.verdict { display: flex; align-items: center; gap: 0.45rem; margin: -0.25rem 0 1rem; padding: 0.5rem 0.75rem; border-radius: 12px; font-weight: 600; font-size: 0.9rem; }
	.verdict.good { color: var(--good); background: color-mix(in srgb, var(--good) 12%, transparent); }
	.verdict.bad { color: var(--bad-text); background: color-mix(in srgb, var(--bad) 16%, transparent); }
	.chip-stat, .chip-btn { display: inline-flex; align-items: center; gap: 0.35rem; background: var(--surface-2); border: none; border-radius: 999px; padding: 0.35rem 0.75rem; font-size: 0.82rem; color: var(--text-2); }
	.chip-stat strong { color: var(--text-1); font-variant-numeric: tabular-nums; }
	.chip-btn { color: var(--neutral); cursor: pointer; text-decoration: none; }

	textarea { width: 100%; resize: vertical; }
	input.portion { width: 96px; }

	.methods { display: grid; grid-template-columns: repeat(4, 1fr); gap: 0.5rem; margin: 0.6rem 0; }
	button.method { display: flex; flex-direction: column; align-items: center; gap: 0.35rem; padding: 0.8rem 0.25rem 0.65rem; border-radius: 16px; background: var(--surface-2); border: 1px solid transparent; font-size: 0.78rem; color: var(--text-2); transition: background 0.15s, transform 0.1s, color 0.15s; }
	button.method :global(svg) { color: var(--text-1); }
	button.method:hover:not(:disabled) { background: var(--border); color: var(--text-1); }
	button.method:active:not(:disabled) { transform: scale(0.96); }

	.search { display: flex; align-items: center; gap: 0.5rem; background: var(--bg); border: 1px solid var(--border); border-radius: 14px; padding: 0 0.85rem; color: var(--text-3); }
	.search:focus-within { outline: 2px solid color-mix(in srgb, var(--neutral) 60%, transparent); border-color: transparent; }
	.search input { flex: 1; border: none; background: none; padding: 0.7rem 0; min-width: 0; }
	.search input:focus { outline: none; }


	.pad { padding: 0.6rem 0.8rem; display: flex; align-items: center; gap: 0.4rem; }

	.search-results { list-style: none; margin: 0.5rem 0 0; padding: 0; max-height: 340px; overflow-y: auto; border: 1px solid var(--border); border-radius: 14px; background: var(--bg); }
	.search-results li { border-bottom: 1px solid var(--grid); }
	.search-results li:last-child { border-bottom: none; }
	.search-results .pick { width: 100%; display: flex; align-items: center; gap: 0.75rem; background: none; border: none; border-radius: 0; padding: 0.6rem 0.8rem; text-align: left; }
	.search-results .pick:hover { background: var(--surface-2); }
	.search-results .e-brand { color: var(--text-3); font-size: 0.78rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 140px; }
	.kcal100 { display: inline-flex; align-items: center; gap: 0.2rem; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }
	.kcal100 :global(svg) { color: var(--kcal); }
	.kcal100 small { color: var(--text-3); font-weight: 400; }

	.photo-preview { display: block; max-width: 100%; max-height: 220px; border-radius: 14px; margin: 0.75rem 0 0; }
	.auto-accept { display: flex; align-items: center; gap: 0.45rem; font-size: 0.8rem; color: var(--text-2); margin: -0.15rem 0 0.6rem; cursor: pointer; }
	.auto-accept input { width: 16px; height: 16px; accent-color: var(--accent, #4ade80); }
	.pending { list-style: none; margin: 0 0 0.6rem; padding: 0; display: flex; flex-direction: column; gap: 0.3rem; }
	.pending li { display: flex; align-items: center; gap: 0.45rem; font-size: 0.78rem; color: var(--text-2); background: var(--surface-2); border-radius: 10px; padding: 0.4rem 0.55rem; }
	.pending li.done { color: var(--text-1); }
	.pending li.bad { color: var(--bad, #f87171); }
	.pending .p-text { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.pending .p-state { opacity: 0.8; white-space: nowrap; }
	.pending .p-x { background: none; border: 0; color: inherit; padding: 0 0.1rem; cursor: pointer; opacity: 0.7; }
	.result { margin-top: 1rem; border-top: 1px solid var(--border); padding-top: 1rem; }
	.result-head { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; }
	.result-head :global(.src) { background: var(--surface-2); }
	.items { list-style: none; margin: 0.5rem 0; padding: 0; font-size: 0.88rem; }
	.items li { display: flex; gap: 0.6rem; align-items: baseline; padding: 0.25rem 0; border-bottom: 1px dashed var(--grid); }
	.items li:last-child { border-bottom: none; }
	.it-name { flex: 1 1 auto; min-width: 0; }
	.it-kcal { font-variant-numeric: tabular-nums; min-width: 3rem; text-align: right; }
	.grams-row { display: flex; align-items: center; gap: 0.5rem; margin: 0.75rem 0; flex-wrap: wrap; }
	.grams-row select { max-width: 100%; min-width: 0; flex: 1 1 12rem; }
	.est { background: var(--surface-2); border-radius: 16px; padding: 0.8rem; margin: 0.75rem 0; }
	.est-kcal { display: flex; align-items: center; gap: 0.35rem; color: var(--text-3); margin-bottom: 0.55rem; }
	.est-kcal :global(svg) { color: var(--kcal); }
	.est-kcal strong { color: var(--text-1); font-size: 1.5rem; font-variant-numeric: tabular-nums; }
	.after { display: flex; flex-wrap: wrap; align-items: center; gap: 0.35rem; margin: 0 0 0.75rem; }
	.after-label { font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.04em; color: var(--text-3); margin-right: 0.15rem; }
	.after-chip { display: inline-flex; align-items: center; gap: 0.25rem; border-radius: 999px; padding: 0.25rem 0.6rem; font-size: 0.82rem; font-variant-numeric: tabular-nums; background: var(--surface-2); color: var(--text-2); }
	.after-chip small { color: var(--text-3); }
	.after-chip.good { color: var(--good); background: color-mix(in srgb, var(--good) 12%, transparent); }
	.after-chip.bad { color: var(--bad-text); background: color-mix(in srgb, var(--bad) 16%, transparent); }
	.result-actions { display: flex; justify-content: flex-end; align-items: center; gap: 0.5rem; }

	.details-card summary { list-style: none; cursor: pointer; margin-bottom: 0; }
	.details-card[open] summary { margin-bottom: 0.85rem; }
	.details-card summary::-webkit-details-marker { display: none; }
	.details-card summary :global(.sum-chev) { margin-left: auto; color: var(--text-3); transition: transform 0.15s; }
	.details-card[open] summary :global(.sum-chev) { transform: rotate(180deg); }
	.day-bar { margin: -0.25rem 0 0.75rem; }
	.empty { display: flex; flex-direction: column; align-items: center; gap: 0.5rem; color: var(--text-3); padding: 1.25rem 0 0.5rem; margin: 0; font-size: 0.9rem; }
	.entries { list-style: none; margin: 0; padding: 0; }
	.entries li { border-bottom: 1px solid var(--grid); }
	.entries li:last-child { border-bottom: none; }
	button.row { width: 100%; display: flex; align-items: center; gap: 0.7rem; padding: 0.6rem 0; background: none; border: none; border-radius: 0; text-align: left; }
	.e-main { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 0.1rem; }
	.e-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.e-macro { color: var(--text-3); font-size: 0.78rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.e-macro b { font-weight: 700; margin-left: 0.15rem; }
	.e-bar { width: 100%; max-width: 160px; margin-top: 0.3rem; }
	.e-kcal { white-space: nowrap; font-variant-numeric: tabular-nums; min-width: 4.5rem; text-align: right; }
	.e-kcal small { color: var(--text-3); font-weight: 400; }
	.chev { color: var(--text-3); display: grid; transition: transform 0.15s; }
	li.open .chev { transform: rotate(180deg); }
	b.protein { color: var(--protein); }
	b.carbs { color: var(--carbs); }
	b.fat { color: var(--fat); }


	.weight-row { display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 0.75rem; }
	.weight-input { display: flex; align-items: center; gap: 0.3rem; background: var(--bg); border: 1px solid var(--border); border-radius: 999px; padding: 0 0.9rem 0 0.2rem; }
	.weight-input input { width: 5rem; border: none; background: none; font-size: 1.15rem; font-variant-numeric: tabular-nums; text-align: right; padding: 0.5rem 0.2rem; }
	.weight-input input:focus { outline: none; }
	.weight-input span { color: var(--text-3); }
	.last-weight { text-decoration: none; display: inline-flex; align-items: center; gap: 0.3rem; margin-left: auto; color: var(--text-3); font-size: 0.8rem; font-variant-numeric: tabular-nums; }


	@media (max-width: 420px) {
		.tiles { gap: 0.4rem; }
		button.method { font-size: 0.75rem; }
		.last-weight { margin-left: 0; width: 100%; }
	}
</style>
