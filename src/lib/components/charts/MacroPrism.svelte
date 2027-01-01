<script lang="ts">
	/** Trójkąt makr rozciągnięty w czasie: przekrój = proporcje, głębokość = data, świecąca linia = dieta. */
	import { isGap, timeTicks, type Mix, type MixPoint } from '../../evolution';
	import { MACROS } from './format';
	import { blend, depthOf, label, labels, LONG, rgba, stroke, type Cam, type P3 } from './space';
	import Space3D from './Space3D.svelte';

	let { days, from, to, path, goal, low, size, at = $bindable(), valueText }: { days: MixPoint[]; from: string; to: string; path: MixPoint[]; goal: Mix | null; low: Mix; size: number; at: number; valueText: string } = $props();
	const TALL = Math.sqrt(3) / 2;
	const TOP: [number, number] = [0, (TALL * 2) / 3];
	const LEFT: [number, number] = [-0.5, -TALL / 3];
	const RIGHT: [number, number] = [0.5, -TALL / 3];
	const CORNERS = [TOP, LEFT, RIGHT];
	const SLICES = 36;
	const flat = (v: Mix): [number, number] => {
		const [p, , f] = v.map((x, i) => (x - low[i]) / size);
		return [f + p / 2 - 0.5, p * TALL - TALL / 3];
	};
	const place = (p: MixPoint): P3 => [...flat(p.v), depthOf(p.date, from, to)];
	const line = $derived(path.map(place));
	const dots = $derived(days.map(place));
	const ticks = $derived(timeTicks(from, to));
	const box = CORNERS.flatMap(([x, y]) => [-LONG / 2, LONG / 2].map((z): P3 => [x, y, z]));

	const draw = $derived((cam: Cam) => {
		const { ctx } = cam;
		const hue = MACROS.map((m) => cam.color(m.key));
		const [old, fresh] = [cam.color('kcal'), cam.color('text-1')];
		const now = line[at][2];
		const ends = [-LONG / 2, LONG / 2];
		const tri = (z: number) => [...CORNERS, TOP].map(([x, y]): P3 => [x, y, z]);
		// ściany: najpierw tylne, przednie na końcu i słabiej, żeby nie zasłaniały linii
		const walls = [[0, 1], [1, 2], [2, 0]].map(([a, b]) => {
			const [A, B] = [CORNERS[a], CORNERS[b]];
			const quad: P3[] = [[...A, ends[0]], [...B, ends[0]], [...B, ends[1]], [...A, ends[1]]];
			// normalna na zewnątrz: od środka trójkąta do środka boku
			const mid: P3 = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2, 0];
			return { a, b, quad, front: cam.at(mid)[2] > cam.at([0, 0, 0])[2] };
		});
		const wall = (w: (typeof walls)[number]) => {
			const q = w.quad.map(cam.at);
			const g = ctx.createLinearGradient(q[0][0], q[0][1], q[1][0], q[1][1]);
			const alpha = w.front ? 0.07 : 0.2;
			g.addColorStop(0, rgba(hue[w.a], alpha));
			g.addColorStop(1, rgba(hue[w.b], alpha));
			ctx.beginPath();
			q.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
			ctx.fillStyle = g;
			ctx.fill();
		};
		const cloud = (z: number, alpha: number) =>
			cam.plane(z, () => {
				ctx.beginPath();
				CORNERS.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
				ctx.closePath();
				CORNERS.forEach(([x, y], i) => {
					const g = ctx.createRadialGradient(x, y, 0, x, y, 0.78);
					g.addColorStop(0, rgba(hue[i], alpha));
					g.addColorStop(1, rgba(hue[i], 0));
					ctx.fillStyle = g;
					ctx.fill();
				});
			});
		const tone = (i: number) => blend(old, fresh, i / Math.max(1, line.length - 1));
		const segment = (i: number) => {
			const later = i > at;
			const c = tone(i);
			const w = 1.6 + (i / line.length) * 2;
			if (isGap(path[i - 1].date, path[i].date)) return stroke(cam, [line[i - 1], line[i]], rgba(c, later ? 0.15 : 0.45), 1, [2, 5]);
			stroke(cam, [line[i - 1], line[i]], rgba(c, later ? 0.22 : 1), later ? 1.2 : w);
		};
		const dot = (p: P3, r: number, style: string) => {
			const [x, y] = cam.at(p);
			ctx.beginPath();
			ctx.arc(x, y, r, 0, 7);
			ctx.fillStyle = style;
			ctx.fill();
		};
		const plane = () => {
			cloud(now, 0.42);
			stroke(cam, tri(now), rgba(fresh, 0.75), 1.3);
		};

		for (const w of walls) if (!w.front) wall(w);
		// warstwy od najdalszej: kolorowa mgła, dni, linia i zaznaczony przekrój przeplatają się w prawdziwej kolejności
		const jobs: { z: number; run: () => void }[] = [];
		for (let i = 0; i < SLICES; i++) {
			const z = LONG * ((i + 0.5) / SLICES - 0.5);
			jobs.push({ z, run: () => cloud(z, 0.034) });
		}
		for (const t of ticks) jobs.push({ z: depthOf(t.date, from, to), run: () => stroke(cam, tri(depthOf(t.date, from, to)), rgba(cam.color('text-3'), 0.3), 0.8) });
		for (const z of ends) jobs.push({ z, run: () => stroke(cam, tri(z), rgba(cam.color('text-3'), 0.8), 1) });
		for (const p of dots) jobs.push({ z: p[2], run: () => dot(p, 1.8, rgba(fresh, p[2] > now ? 0.12 : 0.4)) });
		for (let i = 1; i < line.length; i++) jobs.push({ z: (line[i - 1][2] + line[i][2]) / 2, run: () => segment(i) });
		// poświata w dłuższych kawałkach, bo na złączach krótkich robiłyby się koraliki
		for (let i = 0; i < at; i += 8) {
			const part = line.slice(i, Math.min(at, i + 8) + 1);
			if (path.slice(i, i + part.length).some((p, k, all) => k > 0 && isGap(all[k - 1].date, p.date))) continue;
			const w = 1.6 + (i / line.length) * 2;
			jobs.push({
				z: part[0][2],
				run: () => {
					stroke(cam, part, rgba(tone(i), 0.1), w * 5, [], 'butt');
					stroke(cam, part, rgba(tone(i), 0.2), w * 2.4, [], 'butt');
				}
			});
		}
		jobs.push({ z: now, run: plane });
		jobs.sort((a, b) => (cam.newNear ? a.z - b.z : b.z - a.z));
		if (goal) {
			const g = flat(goal);
			stroke(cam, [[...g, ends[0]], [...g, ends[1]]], rgba(cam.color('good'), 0.75), 1.4, [5, 5]);
		}
		for (const j of jobs) j.run();
		for (const w of walls) if (w.front) wall(w);
		for (const [x, y] of CORNERS) stroke(cam, [[x, y, ends[0]], [x, y, ends[1]]], rgba(cam.color('text-3'), 0.55), 1);

		dot(line[at], 9, rgba(tone(at), 0.25));
		dot(line[at], 5, rgba(fresh));
		if (goal) label(cam, 'cel', [...flat(goal), ends[1]], 'good');
		const end = cam.newNear ? ends[1] : ends[0];
		labels(cam, MACROS.map((m, i) => ({ text: m.label, p: [CORNERS[i][0] * 1.16, CORNERS[i][1] * 1.16, end] })), 'text-1', 12);
		// daty tylko, gdy oś czasu nie patrzy prosto w oko
		const [a, b] = [cam.at([...LEFT, ends[0]]), cam.at([...LEFT, ends[1]])];
		if (Math.hypot(a[0] - b[0], a[1] - b[1]) > 130) {
			let last: P3 | null = cam.at([LEFT[0] * 1.16, LEFT[1] * 1.16, end]);
			for (const t of ticks) {
				const p: P3 = [LEFT[0] * 1.12, LEFT[1] - 0.09, depthOf(t.date, from, to)];
				const s = cam.at(p);
				if (last && Math.hypot(s[0] - last[0], s[1] - last[1]) < 34) continue;
				label(cam, t.label, p, 'text-3', 10);
				last = s;
			}
		}
	});
</script>

<Space3D {draw} {box} spots={line} bind:at name="Proporcje makr w czasie, model 3D" {valueText} />
