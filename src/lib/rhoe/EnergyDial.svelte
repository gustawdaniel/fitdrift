<script lang="ts">
	import { onMount } from 'svelte';
	import Fuel from '@lucide/svelte/icons/fuel';
	import { createDial, FACE, HUB, type Dial, type Slices } from './dial';
	import { useUi } from './msgs';

	/**
	 * Koło = dzienny cel. Kolorowe części to zjedzona energia z białka, węgli i tłuszczu, ciemna to, co zostało.
	 * Podziałka, liczby i proste kolory są w SVG, więc wykres jest czytelny także bez WebGL.
	 */
	let { kcal, target, protein, carbs, fat, absorbed }: { kcal: number; target: number; protein: number; carbs: number; fat: number; absorbed: number } = $props();
	const ui = useUi();
	let canvas: HTMLCanvasElement;
	let dial = $state.raw<Dial | null>(null);

	const filled = $derived(target > 0 ? Math.min(1, kcal / target) : 0);
	const slices = $derived.by((): Slices => {
		const e = [protein * 4, carbs * 4, fat * 9];
		const sum = e[0] + e[1] + e[2];
		return sum > 0 ? [(e[0] / sum) * filled, (e[1] / sum) * filled, (e[2] / sum) * filled, 0] : [0, 0, 0, filled];
	});
	const left = $derived(Math.round(target - kcal));
	const spoken = $derived(`${ui().t.dial}: ${ui().num(kcal)} ${ui().t.of} ${ui().num(target)} kcal. ${ui().t.protein} ${ui().num(protein)} g, ${ui().t.carbs} ${ui().num(carbs)} g, ${ui().t.fat} ${ui().num(fat)} g`);

	// rysunek w skali 100: przeglądarki zaokrąglają bardzo małe pismo
	const Z = 100;
	const V = (FACE + 0.06) * Z;
	const at = (part: number, r: number) => [Math.sin(part * Math.PI * 2) * r * Z, -Math.cos(part * Math.PI * 2) * r * Z];
	const ticks = $derived(Array.from({ length: Math.floor(target / 100) }, (_, i) => i * 100).map((k) => ({ k, part: k / target, big: k % 500 === 0 })));
	// liczby przy samej górze weszłyby na ikonę
	const labels = $derived(ticks.filter((t) => t.big && t.part > 0.05 && t.part < 0.94));
	const COLORS = ['var(--protein)', 'var(--carbs)', 'var(--fat)', 'var(--text-3)'];
	const arcs = $derived(slices.map((v, i) => ({ v, from: slices.slice(0, i).reduce((a, b) => a + b, 0), color: COLORS[i] })).filter((a) => a.v > 0.001));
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
	$effect(() => dial?.set(slices));
	let seen = 0;
	$effect(() => {
		if (absorbed > seen) dial?.absorb();
		seen = absorbed;
	});
</script>

<div class="space">
	<div class="dial" role="img" aria-label={spoken}>
		<canvas bind:this={canvas} class:drawn={dial}></canvas>
		<svg viewBox="{-V} {-V} {V * 2} {V * 2}" aria-hidden="true">
			{#if !dial}
				<circle r={FACE * Z} class="face" />
				<circle r={MID} class="ring" stroke-width={(1 - HUB) * Z} />
				{#each arcs as a, i (i)}<circle r={MID} fill="none" stroke={a.color} stroke-width={(1 - HUB) * Z} stroke-dasharray="{a.v * LEN} {LEN}" transform="rotate({a.from * 360 - 90})" />{/each}
			{/if}
			{#each ticks as t (t.k)}
				{#if t.k}<line x1={at(t.part, 1.045)[0]} y1={at(t.part, 1.045)[1]} x2={at(t.part, t.big ? 1.125 : 1.085)[0]} y2={at(t.part, t.big ? 1.125 : 1.085)[1]} class:big={t.big} class:on={t.part <= filled} />{/if}
			{/each}
			{#each labels as t (t.k)}<text x={at(t.part, 1.222)[0]} y={at(t.part, 1.222)[1]} class:on={t.part <= filled}>{t.k}</text>{/each}
		</svg>
		<span class="full" class:on={filled >= 1}><Fuel size="100%" strokeWidth={1.6} /></span>
		<div class="read rh-num" aria-hidden="true">
			<strong>{ui().num(kcal)}</strong>
			<span>/ {ui().num(target)} kcal</span>
			<span class="left">{ui().num(Math.abs(left))} {left >= 0 ? ui().t.left : ui().t.over}</span>
		</div>
	</div>
</div>

<style>
	.space { width: 100%; height: 100%; display: grid; place-items: center; container-type: size; }
	.dial { position: relative; width: min(100cqw, 100cqh, 440px); aspect-ratio: 1; container-type: inline-size; }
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
	.full { position: absolute; left: 50%; top: 3.9%; width: 5.4%; transform: translateX(-50%); color: var(--text-3); line-height: 0; }
	.full.on { color: var(--kcal); }
	.read { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0.15em; font-size: max(11px, 3.5cqw); color: var(--text-2); }
	/* pogrubione są tylko zjedzone kalorie */
	.read strong { font-family: 'Oxanium Digits', Oxanium, sans-serif; font-size: 3.05em; font-weight: 700; line-height: 1; letter-spacing: -0.01em; color: var(--text-1); }
	.left { color: var(--text-1); }
</style>
