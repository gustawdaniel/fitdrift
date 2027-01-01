<script lang="ts">
	import { onMount } from 'svelte';
	import type { Energy, Sphere } from './sphere';

	let { energy, absorbed, label }: { energy: Energy; absorbed: number; label: string } = $props();
	let canvas: HTMLCanvasElement;
	let sphere = $state.raw<Sphere | null>(null);
	let drawn = $state(false);

	// three.js dociąga się po pokazaniu ekranu, więc nie opóźnia zapisywania jedzenia
	onMount(() => {
		let gone = false;
		const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
		const ro = new ResizeObserver(() => sphere?.resize());
		ro.observe(canvas);
		import('./sphere')
			.then(({ createSphere }) => {
				if (gone) return;
				sphere = createSphere(canvas, still);
				drawn = true;
			})
			.catch(() => {
				// bez WebGL zostaje rysunek z CSS
			});
		return () => {
			gone = true;
			ro.disconnect();
			sphere?.destroy();
		};
	});
	$effect(() => sphere?.set({ ...energy }));
	let seen = 0;
	$effect(() => {
		if (absorbed > seen && sphere) sphere.absorb();
		if (sphere) seen = absorbed;
	});
</script>

<div class="energy" role="img" aria-label={label}>
	{#if !drawn}
		<span class="still" style:--k={0.35 + Math.min(energy.kcal, 1) * 0.65} style:--p={energy.protein} style:--c={energy.carbs} style:--f={energy.fat}></span>
	{/if}
	<canvas bind:this={canvas} class:drawn></canvas>
</div>

<style>
	.energy { position: relative; width: 100%; height: 100%; display: grid; place-items: center; }
	canvas { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; transition: opacity 0.6s; }
	canvas.drawn { opacity: 1; }
	.still {
		height: 72%; aspect-ratio: 1; border-radius: 50%; opacity: var(--k);
		background:
			radial-gradient(circle at 50% 50%, #d9fff0 0, #36d6a0 7%, transparent 34%),
			radial-gradient(ellipse 60% 20% at 38% 40%, rgb(79 216 242 / calc(0.2 + var(--p) * 0.45)), transparent),
			radial-gradient(ellipse 24% 60% at 62% 52%, rgb(246 178 78 / calc(0.2 + var(--c) * 0.45)), transparent),
			radial-gradient(ellipse 60% 22% at 50% 68%, rgb(171 140 255 / calc(0.2 + var(--f) * 0.45)), transparent);
		box-shadow: inset 0 0 34px #36d6a059, 0 0 50px #36d6a02e; border: 1px solid #7fe9c64d;
	}
</style>
