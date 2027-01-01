<script lang="ts">
	/** Róża składników wyciągnięta w czasie: każdy składnik to płetwa, której wysokość pokazuje część normy. */
	import { adequacy, isGap, timeTicks, type NutrientPoint } from '../../evolution';
	import { blend, depthOf, label, LONG, rgba, stroke, type Cam, type P3 } from './space';
	import Space3D from './Space3D.svelte';

	let { defs, points, focus, at = $bindable(), valueText }: { defs: { label: string; limit: boolean }[]; points: NutrientPoint[]; focus: number | null; at: number; valueText: string } = $props();
	const R0 = 0.1;
	const FULL = 0.42;
	const CAP = 1.5;
	const radius = (part: number) => R0 + Math.min(CAP, part) * (FULL - R0);
	const from = $derived(points[0].date);
	const to = $derived(points[points.length - 1].date);
	const z = $derived(points.map((p) => depthOf(p.date, from, to)));
	/** pierwszy składnik na górze, dalej zgodnie z zegarem */
	const ray = (k: number, r: number, depth: number): P3 => {
		const a = (k / defs.length) * 2 * Math.PI;
		return [Math.sin(a) * r, Math.cos(a) * r, depth];
	};
	const ring = (r: number, depth: number) => Array.from({ length: 49 }, (_, i): P3 => [Math.sin((i / 48) * 2 * Math.PI) * r, Math.cos((i / 48) * 2 * Math.PI) * r, depth]);
	const ticks = $derived(timeTicks(from, to));
	const SIDE = radius(CAP);
	const box = [-SIDE, SIDE].flatMap((x) => [-SIDE, SIDE].flatMap((y) => [-LONG / 2, LONG / 2].map((d): P3 => [x, y, d])));

	const draw = $derived((cam: Cam) => {
		const { ctx } = cam;
		const [poor, good, ink, dim] = [cam.color('fat'), cam.color('good'), cam.color('text-1'), cam.color('text-3')];
		const tone = (part: number, k: number) => blend(poor, good, (adequacy(part, defs[k].limit) - 0.3) / 0.7);
		const shape = (pts: P3[], style: string) => {
			ctx.beginPath();
			pts.forEach((p, i) => {
				const [x, y] = cam.at(p);
				if (i) ctx.lineTo(x, y);
				else ctx.moveTo(x, y);
			});
			ctx.closePath();
			ctx.fillStyle = style;
			ctx.fill();
		};
		const jobs: { d: number; run: () => void }[] = [];
		const add = (pts: P3[], run: () => void) => jobs.push({ d: pts.reduce((s, p) => s + cam.at(p)[2], 0) / pts.length, run });
		defs.forEach((_, k) => {
			const faded = focus != null && focus !== k;
			for (let i = 1; i < points.length; i++) {
				const [a, b] = [points[i - 1].part[k], points[i].part[k]];
				if (a == null || b == null || isGap(points[i - 1].date, points[i].date)) continue;
				const c = tone((a + b) / 2, k);
				const power = (faded ? 0.25 : 1) * (i > at ? 0.3 : 1);
				const rim: P3[] = [ray(k, radius(a), z[i - 1]), ray(k, radius(b), z[i])];
				const fin: P3[] = [ray(k, R0, z[i - 1]), ...rim, ray(k, R0, z[i])];
				add(fin, () => {
					shape(fin, rgba(c, 0.3 * power));
					stroke(cam, rim, rgba(c, 0.16 * power), 8);
					stroke(cam, rim, rgba(c, power), focus === k ? 3.4 : 2.2);
				});
			}
		});
		// rura normy: walec 100% z cienkich, przezroczystych listew
		const N = 32;
		for (let i = 0; i < N; i++) {
			const edge = (j: number, d: number): P3 => [Math.sin((j / N) * 2 * Math.PI) * FULL, Math.cos((j / N) * 2 * Math.PI) * FULL, d];
			const q = [edge(i, -LONG / 2), edge(i + 1, -LONG / 2), edge(i + 1, LONG / 2), edge(i, LONG / 2)];
			add(q, () => shape(q, rgba(cam.color('kcal'), 0.07)));
		}
		for (const d of [-LONG / 2, ...ticks.map((t) => depthOf(t.date, from, to)), LONG / 2]) add([[0, 0, d]], () => stroke(cam, ring(FULL, d), rgba(dim, Math.abs(d) > LONG / 2 - 1e-6 ? 0.9 : 0.35), 1));
		jobs.sort((a, b) => a.d - b.d);
		for (const j of jobs) j.run();

		// zaznaczony moment: płatki jak w płaskiej róży
		const now = points[at];
		stroke(cam, ring(FULL, z[at]), rgba(ink, 0.9), 1.5);
		now.part.forEach((part, k) => {
			if (part == null) return;
			const w = 0.36;
			const arc = Array.from({ length: 9 }, (_, i) => ray(k - w + (i / 8) * 2 * w, radius(part), z[at]));
			shape([...arc, ray(k + w, R0, z[at]), ray(k - w, R0, z[at])], rgba(tone(part, k), focus != null && focus !== k ? 0.2 : 0.75));
		});
		const end = cam.newNear ? LONG / 2 : -LONG / 2;
		defs.forEach((n, k) => label(cam, n.label, ray(k, SIDE + 0.05, end), points.some((p) => p.part[k] != null) ? (focus === k ? 'text-1' : 'text-2') : 'text-3', focus === k ? 12 : 10.5));
		const [a, b] = [cam.at([0, 0, -LONG / 2]), cam.at([0, 0, LONG / 2])];
		if (Math.hypot(a[0] - b[0], a[1] - b[1]) > 130) {
			let last: P3 | null = null;
			for (const t of ticks) {
				const p: P3 = [0, -SIDE - 0.05, depthOf(t.date, from, to)];
				const s = cam.at(p);
				if (last && Math.hypot(s[0] - last[0], s[1] - last[1]) < 34) continue;
				label(cam, t.label, p, 'text-3', 10);
				last = s;
			}
		}
	});
</script>

<Space3D {draw} {box} spots={z.map((d): P3 => [0, 0, d])} bind:at name="Witaminy i minerały w czasie, model 3D" {valueText} />
