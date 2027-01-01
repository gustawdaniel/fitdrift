/** Mały silnik 3D na canvasie 2D. Rzut równoległy: nie zniekształca proporcji, a każdy przekrój to zwykłe przekształcenie afiniczne. */
export type P3 = [number, number, number];
export interface View { yaw: number; pitch: number }
export type Rgb = [number, number, number];
export interface Cam {
	ctx: CanvasRenderingContext2D;
	/** punkt świata → ekran [x, y] i głębia (większa = bliżej oka) */
	at: (p: P3) => P3;
	/** rysowanie w płaszczyźnie przekroju dla danego z; jednostki świata */
	plane: (z: number, draw: () => void) => void;
	color: (name: string) => Rgb;
	/** nowszy koniec osi czasu jest bliżej oka */
	newNear: boolean;
}
/** Oś czasu ma długość LONG i środek w zerze; nowsze dni są bliżej oka. */
export const LONG = 2.3;
export const VIEWS = {
	space: { label: 'Przestrzeń', yaw: 0.72, pitch: 0.36 },
	front: { label: 'Przekrój', yaw: 0, pitch: 0 },
	side: { label: 'Bok', yaw: Math.PI / 2, pitch: 0 },
	top: { label: 'Z góry', yaw: Math.PI / 2, pitch: Math.PI / 2 - 0.001 }
} as const;

export function rotate([x, y, z]: P3, { yaw, pitch }: View): P3 {
	const a = x * Math.cos(yaw) + z * Math.sin(yaw);
	const b = -x * Math.sin(yaw) + z * Math.cos(yaw);
	return [a, y * Math.cos(pitch) - b * Math.sin(pitch), y * Math.sin(pitch) + b * Math.cos(pitch)];
}
export const rgba = (c: Rgb, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
export const blend = (a: Rgb, b: Rgb, t: number): Rgb => [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * Math.min(1, Math.max(0, t)))) as Rgb;
/** Pozycja daty na osi czasu: odstępy są prawdziwe, więc przerwy w zapisach widać. */
export const depthOf = (date: string, from: string, to: string) => LONG * ((Date.parse(date) - Date.parse(from)) / Math.max(1, Date.parse(to) - Date.parse(from)) - 0.5);

export function label(cam: Cam, text: string, p: P3, color = 'text-2', size = 11, align: CanvasTextAlign = 'center') {
	const { ctx } = cam;
	const [px, y] = cam.at(p);
	ctx.font = `${size}px system-ui, sans-serif`;
	// napis zawsze w całości w kadrze
	const half = ctx.measureText(text).width / 2 + 3;
	const x = align === 'center' ? Math.min(ctx.canvas.clientWidth - half, Math.max(half, px)) : px;
	ctx.textAlign = align;
	ctx.textBaseline = 'middle';
	ctx.lineJoin = 'round';
	ctx.lineWidth = 4;
	ctx.strokeStyle = rgba(cam.color('surface'), 0.85);
	ctx.strokeText(text, x, y);
	ctx.fillStyle = rgba(cam.color(color));
	ctx.fillText(text, x, y);
}
/** Napisy, które w tym widoku wypadają w jednym miejscu, łączy w jeden. */
export function labels(cam: Cam, items: { text: string; p: P3 }[], color: string, size: number) {
	const groups: { text: string; p: P3 }[] = [];
	for (const it of items) {
		const [x, y] = cam.at(it.p);
		const twin = groups.find((g) => {
			const [gx, gy] = cam.at(g.p);
			return Math.abs(gx - x) < 46 && Math.abs(gy - y) < 13;
		});
		if (twin) twin.text += ` / ${it.text}`;
		else groups.push({ ...it });
	}
	for (const g of groups) label(cam, g.text, g.p, color, size);
}
export function stroke(cam: Cam, pts: P3[], color: string, width: number, dash: number[] = [], cap: CanvasLineCap = 'round') {
	const { ctx } = cam;
	ctx.beginPath();
	pts.forEach((p, i) => {
		const [x, y] = cam.at(p);
		if (i) ctx.lineTo(x, y);
		else ctx.moveTo(x, y);
	});
	ctx.setLineDash(dash);
	ctx.strokeStyle = color;
	ctx.lineWidth = width;
	ctx.lineCap = cap;
	ctx.lineJoin = 'round';
	ctx.stroke();
	ctx.setLineDash([]);
}
