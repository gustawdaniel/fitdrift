<script lang="ts">
	import { onMount } from 'svelte';
	import Fuel from '@lucide/svelte/icons/fuel';
	import { createDial, FACE, HUB, type Dial, type Slices } from './dial';
	import { useUi } from './msgs';

	/**
	 * Koło zaczyna się na dole i idzie zgodnie z zegarem. Całe to cel i 20% zapasu, a zielona wskazówka „cel” pokazuje dzienny cel.
	 * Powyżej skali zegar stoi na końcu, a w środku jest „2760+”: dokładną liczbę zna dziennik, zegar nie ma straszyć.
	 * Kolorowe części to zjedzona energia z białka, węgli i tłuszczu.
	 * Podziałka, liczby i proste kolory są w SVG, więc wykres jest czytelny także bez WebGL.
	 */
	let { kcal, target, protein, carbs, fat, absorbed, error = 0, caption, small = false }: { kcal: number; target: number; protein: number; carbs: number; fat: number; absorbed: number; /** typowy błąd sumy w kcal: pokazuje go łuk, a wskazówka na dużej tarczy drga w jego środkowej 1/3 */ error?: number; /** dopisek nad liczbą, np. przy średniej */ caption?: string; /** mała tarcza: bez liczb na skali i celu w środku, bo byłyby nieczytelne, i z nieruchomą wskazówką */ small?: boolean } = $props();
	const ui = useUi();
	let canvas: HTMLCanvasElement;
	let dial = $state.raw<Dial | null>(null);

	const scale = $derived(target > 0 ? Math.round((target * 1.2) / 10) * 10 : 3000);
	const full = $derived(target > 0 && kcal >= scale);
	const shown = $derived(full ? `${ui().num(scale)}+` : ui().num(kcal));
	const spread = $derived(full ? 0 : error);
	const filled = $derived(Math.min(1, kcal / scale));
	const slices = $derived.by((): Slices => {
		const e = [protein * 4, carbs * 4, fat * 9];
		const sum = e[0] + e[1] + e[2];
		return sum > 0 ? [(e[0] / sum) * filled, (e[1] / sum) * filled, (e[2] / sum) * filled, 0] : [0, 0, 0, filled];
	});
	const spoken = $derived(`${caption || ui().t.dial}: ${shown}${spread >= 1 ? ` ±${ui().num(spread)}` : ''} ${ui().t.of} ${ui().num(target)} kcal. ${ui().t.protein} ${ui().num(protein)} g, ${ui().t.carbs} ${ui().num(carbs)} g, ${ui().t.fat} ${ui().num(fat)} g`);

	// rysunek w skali 100: przeglądarki zaokrąglają bardzo małe pismo
	const Z = 100;
	const V = (FACE + 0.06) * Z;
	const at = (part: number, r: number) => [-Math.sin(part * Math.PI * 2) * r * Z, Math.cos(part * Math.PI * 2) * r * Z];
	const ticks = $derived(Array.from({ length: scale / 100 }, (_, i) => (i + 1) * 100).map((k) => ({ k, part: k / scale, big: k % 500 === 0 })));
	// liczba tuż obok celu weszłaby na jego podpis
	const labels = $derived(ticks.filter((t) => !small && t.big && Math.abs(t.k - target) >= 150));
	const COLORS = ['var(--protein)', 'var(--carbs)', 'var(--fat)', 'var(--text-3)'];
	const arcs = $derived(slices.map((v, i) => ({ v, from: slices.slice(0, i).reduce((a, b) => a + b, 0), color: COLORS[i] })).filter((a) => a.v > 0.001));
	// poświata za tarczą: za makrami świecą tylko ich kolory, czerwień obręczy wygasa miękko przy ich brzegach
	const glow = $derived.by(() => {
		if (!arcs.length) return 'var(--neutral)';
		const soft = Math.min(5, (1 - filled) * 50);
		const stops = arcs.map((a) => `${a.color} ${(a.from * 100 + 1).toFixed(1)}% ${Math.max(a.from * 100 + 1, (a.from + a.v) * 100 - 1).toFixed(1)}%`);
		if (soft > 1) stops.push(`var(--neutral) ${(filled * 100 + soft).toFixed(1)}% ${(100 - soft).toFixed(1)}%`);
		return `conic-gradient(from 180deg, ${stops.join(', ')}, ${arcs[0].color})`;
	});
	const MID = ((1 + HUB) / 2) * Z;
	const LEN = 2 * Math.PI * MID;

	onMount(() => {
		try {
			dial = createDial(canvas, matchMedia('(prefers-reduced-motion: reduce)').matches);
		} catch {
			return; // bez WebGL zostaje SVG
		}
		const ro = new ResizeObserver(() => dial?.resize());
		ro.observe(canvas);
		return () => {
			ro.disconnect();
			dial?.destroy();
		};
	});
	$effect(() => dial?.set(slices, small ? 0 : spread / 3 / scale));
	let seen = 0;
	$effect(() => {
		if (absorbed > seen) dial?.absorb();
		seen = absorbed;
	});
</script>

<div class="space">
	<div class="dial" class:small role="img" aria-label={spoken}>
		<div class="glow" style:background={glow}></div>
		<div class="glow tight" style:background={glow}></div>
		<canvas bind:this={canvas} class:drawn={dial}></canvas>
		<svg viewBox="{-V} {-V} {V * 2} {V * 2}" aria-hidden="true">
			{#if !dial}
				<circle r={FACE * Z} class="face" />
				<circle r={MID} class="ring" stroke-width={(1 - HUB) * Z} />
				{#each arcs as a, i (i)}<circle r={MID} fill="none" stroke={a.color} stroke-width={(1 - HUB) * Z} stroke-dasharray="{a.v * LEN} {LEN}" transform="rotate({a.from * 360 + 90})" />{/each}
			{/if}
			{#each ticks as t (t.k)}
				<line x1={at(t.part, 1.045)[0]} y1={at(t.part, 1.045)[1]} x2={at(t.part, t.big ? 1.125 : 1.085)[0]} y2={at(t.part, t.big ? 1.125 : 1.085)[1]} class:big={t.big} class:on={t.part <= filled} />
			{/each}
			{#each labels as t (t.k)}<text x={at(t.part, 1.222)[0]} y={at(t.part, 1.222)[1]} class:on={t.part <= filled}>{t.k}</text>{/each}
			{#if spread >= 1 && kcal > 0}<path d="M{at(Math.max(0, (kcal - spread) / scale), 1.022).join(' ')}A{1.022 * Z} {1.022 * Z} 0 {(Math.min(scale, kcal + spread) - Math.max(0, kcal - spread)) / scale > 0.5 ? 1 : 0} 1 {at(Math.min(0.9999, (kcal + spread) / scale), 1.022).join(' ')}" class="span" />{/if}
			{#if target > 0}
				{@const [x1, y1] = at(target / scale, HUB + 0.01)}
				{@const [x2, y2] = at(target / scale, 1.09)}
				<line {x1} {y1} {x2} {y2} class="goal" />
				{#if !small}<text x={at(target / scale, 1.222)[0]} y={at(target / scale, 1.222)[1]} class="goal">{ui().t.goal}</text>{/if}
			{/if}
		</svg>
		<div class="read rh-num" aria-hidden="true">
			{#if !small}<span class="full" class:on={target > 0 && kcal >= target}><Fuel size="100%" strokeWidth={1.6} /></span>{/if}
			{#if caption}<span class="caption">{caption}</span>{/if}
			<strong>{shown}</strong>
			{#if spread >= 1}<span class="error">±{ui().num(spread)}</span>{/if}
			{#if !small}<span>/ {ui().num(target)} kcal</span>{/if}
		</div>
	</div>
</div>

<style>
	.space { width: 100%; height: 100%; display: grid; place-items: center; container-type: size; }
	.dial { position: relative; width: min(100cqw, 100cqh, 440px); aspect-ratio: 1; container-type: inline-size; }
	/* nieruchome warstwy pod płótnem: rysują się raz, więc nie grzeją telefonu */
	.glow { position: absolute; inset: 0; border-radius: 50%; filter: blur(28px) saturate(1.35); opacity: 0.75; }
	.glow.tight { inset: 1.4%; filter: blur(5px) saturate(1.2) brightness(1.1); opacity: 0.9; }
	canvas, svg { position: absolute; inset: 0; width: 100%; height: 100%; }
	canvas { opacity: 0; transition: opacity 0.5s; }
	canvas.drawn { opacity: 1; }
	.face { fill: #0b0a0c; stroke: var(--border-strong); stroke-width: 1; }
	.ring { fill: none; stroke: #1b191b; }
	line { stroke: #f1ebe859; stroke-width: 0.8; }
	line.big { stroke: #f1ebe8a6; stroke-width: 1.5; }
	line.on { stroke: #fff3ee; }
	text { fill: var(--text-3); font: 300 8.6px Oxanium, sans-serif; letter-spacing: 0; text-anchor: middle; dominant-baseline: central; }
	text.on { fill: var(--text-1); }
	/* cały zakres niepewności */
	.span { fill: none; stroke: #ff5a68; stroke-width: 2.4; }
	line.goal { stroke: #7dffb5; stroke-width: 2.6; filter: drop-shadow(0 0 1.5px #2bff88) drop-shadow(0 0 5px #2bff88); }
	text.goal { fill: #5dffa3; font-weight: 500; font-size: 9.4px; }
	.full { width: 1.5em; margin-bottom: 0.25em; color: var(--text-3); line-height: 0; }
	.full.on { color: var(--kcal); }
	.read { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0.15em; font-size: max(11px, 3.5cqw); color: var(--text-2); }
	/* mała tarcza: cztery cyfry mają zostawić wolny brzeg w środkowym kole */
	.small .read { font-size: 9.5px; }
	.small .read strong { font-size: 2.75em; }
	/* pogrubione są tylko zjedzone kalorie */
	.read strong { font-family: 'Oxanium Digits', Oxanium, sans-serif; font-size: 3.05em; font-weight: 700; line-height: 1; letter-spacing: -0.01em; color: var(--text-1); }
	.caption { color: var(--text-1); }
	.error { color: #ff5a68; font-size: 1.25em; font-weight: 500; line-height: 1.1; }
</style>
