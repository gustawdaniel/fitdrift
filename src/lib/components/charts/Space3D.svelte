<script lang="ts">
	/** Scena 3D z osią czasu: obracanie, gotowe widoki, suwak czasu i odtwarzanie. Co narysować, decyduje `draw`. */
	import { onMount, untrack } from 'svelte';
	import Pause from '@lucide/svelte/icons/pause';
	import Play from '@lucide/svelte/icons/play';
	import { rotate, VIEWS, type Cam, type P3, type Rgb, type View } from './space';

	let {
		draw,
		box,
		spots,
		at = $bindable(),
		name,
		valueText
	}: {
		draw: (cam: Cam) => void;
		/** narożniki sceny, do dopasowania skali */
		box: P3[];
		/** punkty w kolejności czasu, do wskazywania */
		spots: P3[];
		at: number;
		name: string;
		valueText: string;
	} = $props();
	let canvas = $state<HTMLCanvasElement>();
	let width = $state(0);
	let view = $state<View>({ yaw: VIEWS.space.yaw, pitch: VIEWS.space.pitch });
	let zoom = $state(1);
	let playing = $state(false);
	let theme = $state(0);
	const H = $derived(Math.min(460, Math.max(330, width * 0.8)));
	const PAD = $derived(width < 420 ? 24 : 34);
	// na wąskim ekranie patrzymy bardziej od przodu, żeby przekrój był większy
	const presets = $derived([{ ...VIEWS.space, yaw: width < 420 ? 0.4 : VIEWS.space.yaw }, VIEWS.front, VIEWS.side, VIEWS.top]);
	// dopasowanie na bieżąco: bryła mieści się w kadrze z każdej strony
	const fit = $derived.by(() => {
		const r = box.map((p) => rotate(p, view));
		const [x0, x1] = [Math.min(...r.map((p) => p[0])), Math.max(...r.map((p) => p[0]))];
		const [y0, y1] = [Math.min(...r.map((p) => p[1])), Math.max(...r.map((p) => p[1]))];
		const k = Math.min((width - PAD * 2) / (x1 - x0), (H - PAD * 2) / (y1 - y0), 330) * zoom;
		return { k, x: width / 2 - ((x0 + x1) / 2) * k, y: H / 2 + ((y0 + y1) / 2) * k };
	});
	const project = $derived((p: P3): P3 => {
		const [x, y, z] = rotate(p, view);
		return [fit.x + x * fit.k, fit.y - y * fit.k, z];
	});
	const colors = new Map<string, Rgb>();
	function color(key: string): Rgb {
		const old = colors.get(key);
		if (old) return old;
		// przez piksel, bo motyw może podać kolor w dowolnym zapisie CSS
		const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
		c.fillStyle = getComputedStyle(canvas!).getPropertyValue(`--${key}`).trim() || '#888';
		c.fillRect(0, 0, 1, 1);
		const [r, g, b] = c.getImageData(0, 0, 1, 1).data;
		colors.set(key, [r, g, b]);
		return [r, g, b];
	}
	$effect(() => {
		void theme;
		if (!canvas || !width) return;
		const dpr = Math.min(2, devicePixelRatio || 1);
		canvas.width = Math.round(width * dpr);
		canvas.height = Math.round(H * dpr);
		const ctx = canvas.getContext('2d')!;
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		const to = project;
		draw({
			ctx,
			at: to,
			color,
			newNear: rotate([0, 0, 1], view)[2] >= 0,
			plane(z, inner) {
				const [o, x, y] = [to([0, 0, z]), to([1, 0, z]), to([0, 1, z])];
				ctx.save();
				ctx.transform(x[0] - o[0], x[1] - o[1], y[0] - o[0], y[1] - o[1], o[0], o[1]);
				inner();
				ctx.restore();
			}
		});
	});
	const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
	let frame = 0;
	function turn(to: View) {
		cancelAnimationFrame(frame);
		zoom = 1;
		if (calm()) return void (view = { yaw: to.yaw, pitch: to.pitch });
		const from = { ...view };
		// najkrótszą drogą, nawet po kilku pełnych obrotach
		const dy = ((((to.yaw - from.yaw) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
		const start = performance.now();
		const step = (now: number) => {
			const t = Math.min(1, (now - start) / 600);
			const e = 1 - (1 - t) ** 3;
			view = { yaw: from.yaw + dy * e, pitch: from.pitch + (to.pitch - from.pitch) * e };
			if (t < 1) frame = requestAnimationFrame(step);
		};
		frame = requestAnimationFrame(step);
	}
	$effect(() => {
		if (!playing) return;
		const last = spots.length - 1;
		const first = untrack(() => (at >= last ? 0 : at));
		const start = performance.now();
		const long = (Math.min(12, Math.max(4, last / 12)) * 1000 * (last - first)) / Math.max(1, last);
		let id = requestAnimationFrame(function step(now) {
			const t = Math.min(1, Math.max(0, (now - start) / Math.max(1, long)));
			at = Math.round(first + (last - first) * t);
			if (t < 1) id = requestAnimationFrame(step);
			else playing = false;
		});
		return () => cancelAnimationFrame(id);
	});
	onMount(() => {
		view = { yaw: presets[0].yaw, pitch: presets[0].pitch };
		const seen = new MutationObserver(() => {
			colors.clear();
			theme++;
		});
		seen.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
		return () => {
			seen.disconnect();
			cancelAnimationFrame(frame);
		};
	});

	let drag: { x: number; y: number; view: View; moved: boolean } | null = null;
	function down(e: PointerEvent) {
		cancelAnimationFrame(frame);
		canvas!.setPointerCapture(e.pointerId);
		drag = { x: e.clientX, y: e.clientY, view: { ...view }, moved: false };
	}
	function move(e: PointerEvent) {
		if (!drag) return;
		const [dx, dy] = [e.clientX - drag.x, e.clientY - drag.y];
		if (!drag.moved && Math.hypot(dx, dy) < 5) return;
		drag.moved = true;
		view = { yaw: drag.view.yaw + dx * 0.009, pitch: Math.min(Math.PI / 2, Math.max(-Math.PI / 2, drag.view.pitch + dy * 0.009)) };
	}
	function up(e: PointerEvent) {
		if (drag && !drag.moved && e.type === 'pointerup') {
			const r = canvas!.getBoundingClientRect();
			let best = 26;
			spots.forEach((s, i) => {
				const [x, y] = project(s);
				const far = Math.hypot(x - (e.clientX - r.left), y - (e.clientY - r.top));
				if (far < best) {
					best = far;
					playing = false;
					at = i;
				}
			});
		}
		drag = null;
	}
	function keys(e: KeyboardEvent) {
		const by = { ArrowLeft: [-0.15, 0], ArrowRight: [0.15, 0], ArrowUp: [0, -0.15], ArrowDown: [0, 0.15] }[e.key];
		if (!by) return;
		e.preventDefault();
		cancelAnimationFrame(frame);
		view = { yaw: view.yaw + by[0], pitch: Math.min(Math.PI / 2, Math.max(-Math.PI / 2, view.pitch + by[1])) };
	}
	const near = (v: View) => Math.abs(Math.sin((view.yaw - v.yaw) / 2)) < 0.01 && Math.abs(view.pitch - v.pitch) < 0.02;
</script>

<div class="views" role="group" aria-label="Widok">
	{#each presets as v (v.label)}<button class:on={near(v)} onclick={() => turn(v)}>{v.label}</button>{/each}
	<span class="zoom"><button aria-label="Oddal" onclick={() => (zoom = Math.max(0.6, zoom / 1.25))}>−</button><button aria-label="Przybliż" onclick={() => (zoom = Math.min(4, zoom * 1.25))}>+</button></span>
</div>
<div class="stage" bind:clientWidth={width}>
	<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_interactive_element_to_noninteractive_role -->
	<canvas bind:this={canvas} style:height="{H}px" tabindex="0" role="application" aria-label="{name}. Strzałki obracają widok." onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up} onkeydown={keys}></canvas>
</div>
<div class="time">
	<button class="play" aria-label={playing ? 'Zatrzymaj' : 'Odtwórz w czasie'} onclick={() => (playing = !playing)}>{#if playing}<Pause size={16} />{:else}<Play size={16} />{/if}</button>
	<input type="range" min="0" max={spots.length - 1} value={at} aria-label="Moment w czasie" aria-valuetext={valueText} oninput={(e) => ((playing = false), (at = Number(e.currentTarget.value)))} />
</div>

<style>
	.views { display: flex; flex-wrap: wrap; gap: 0.35rem; }
	button { padding: 0.35rem 0.7rem; border-radius: 999px; font-size: 0.78rem; color: var(--text-2); background: var(--surface-2); border-color: var(--border); }
	button.on { color: var(--text-1); border-color: var(--text-3); }
	.zoom { margin-left: auto; display: inline-flex; gap: 0.25rem; }
	.zoom button { width: 2.1rem; }
	canvas { display: block; width: 100%; cursor: grab; touch-action: pan-y; border-radius: 14px; }
	canvas:active { cursor: grabbing; }
	.time { display: flex; align-items: center; gap: 0.7rem; }
	.play { display: grid; place-items: center; width: 2.4rem; height: 2.4rem; padding: 0; flex: none; color: var(--text-1); }
	input { flex: 1; min-width: 0; padding: 0; accent-color: var(--kcal); background: none; border: 0; }
</style>
