/**
 * Kula energii: błona, plazma i trzy strumienie cząstek (białko, węgle, tłuszcz).
 * Ruch liczy karta graficzna. Żeby telefon się nie grzał: najwyżej 1,5 piksela na punkt, ok. 30 klatek/s,
 * pauza gdy karta jest ukryta, kula poza ekranem albo nikt nie dotknął ekranu od minuty.
 */
import { BufferAttribute, BufferGeometry, Color, CustomBlending, Group, IcosahedronGeometry, Mesh, OneFactor, PerspectiveCamera, PlaneGeometry, Points, Scene, ShaderMaterial, WebGLRenderer } from 'three';

export interface Energy {
	/** 0..1.15 względem celu dnia */
	kcal: number;
	protein: number;
	carbs: number;
	fat: number;
}
export interface Sphere {
	set: (e: Energy) => void;
	absorb: () => void;
	resize: () => void;
	destroy: () => void;
}

const COLORS = { protein: '#4fd8f2', carbs: '#f6b24e', fat: '#ab8cff' } as const;
const STREAMS = [
	{ key: 'protein', tilt: [0.5, 0, 0.35], speed: 0.16, inner: 0.74 },
	{ key: 'carbs', tilt: [-0.75, 0.4, -0.3], speed: -0.22, inner: 0.52 },
	{ key: 'fat', tilt: [1.35, -0.3, 0.9], speed: 0.1, inner: 0.84 }
] as const;
const COUNT = 3600;
const STRANDS = 22;
const IDLE_MS = 60_000;

const NOISE = `
vec3 h3(vec3 p){p=vec3(dot(p,vec3(127.1,311.7,74.7)),dot(p,vec3(269.5,183.3,246.1)),dot(p,vec3(113.5,271.9,124.6)));return -1.+2.*fract(sin(p)*43758.5453);}
float noise(vec3 p){vec3 i=floor(p),f=fract(p),u=f*f*(3.-2.*f);
return mix(mix(mix(dot(h3(i),f),dot(h3(i+vec3(1,0,0)),f-vec3(1,0,0)),u.x),mix(dot(h3(i+vec3(0,1,0)),f-vec3(0,1,0)),dot(h3(i+vec3(1,1,0)),f-vec3(1,1,0)),u.x),u.y),
mix(mix(dot(h3(i+vec3(0,0,1)),f-vec3(0,0,1)),dot(h3(i+vec3(1,0,1)),f-vec3(1,0,1)),u.x),mix(dot(h3(i+vec3(0,1,1)),f-vec3(0,1,1)),dot(h3(i+vec3(1,1,1)),f-vec3(1,1,1)),u.x),u.y),u.z);}`;

const STREAM_VERT = `
attribute vec4 strand; // szerokość, promień, faza, prędkość
attribute vec4 grain;  // kąt, rozrzut, los, wielkość
uniform float uTime,uFill,uAbsorb,uSpeed,uSize;
varying float vA;
void main(){
	float a=grain.x+uTime*uSpeed*strand.w;
	float lat=strand.x+.2*sin(a*2.+strand.z+uTime*.13)+.08*sin(a*5.-strand.z*2.);
	float r=strand.y*(1.+.05*sin(a*3.+strand.z*3.+uTime*.3))+grain.y*.018;
	lat+=(grain.z-.5)*.03;
	vec3 p=vec3(cos(a)*cos(lat),sin(lat),sin(a)*cos(lat))*r;
	float on=step(grain.z,.12+.88*min(uFill,1.));
	float fly=0.;
	if(uAbsorb<1.&&grain.w>.62){
		float t=clamp(uAbsorb*1.9-grain.z*.9,0.,1.);t=t*t*(3.-2.*t);
		float s=(1.-t);
		vec3 from=vec3(grain.y*.45,-2.3,.5)+vec3(sin(t*6.+strand.z)*.22,0.,cos(t*6.+strand.z)*.22)*s;
		p=mix(from,p,t);fly=s*t*4.;
	}
	vec4 mv=modelViewMatrix*vec4(p,1.);
	gl_Position=projectionMatrix*mv;
	float near=smoothstep(-5.6,-3.4,mv.z);
	float pulse=.65+.35*sin(a*3.-uTime*.9+strand.z*4.);
	vA=on*(.16+.84*near)*pulse*(.6+.6*min(uFill,1.15))*(1.-fly*.6)+fly*.16;
	gl_PointSize=uSize*(.5+grain.w*grain.w*1.9)*(.55+near*.7)*(4.2/-mv.z);
}`;
const STREAM_FRAG = `
uniform vec3 uColor;varying float vA;
void main(){float d=length(gl_PointCoord-.5)*2.;float a=pow(max(0.,1.-d),2.2);
vec3 o=mix(uColor,vec3(1.),smoothstep(.72,1.,a)*.5)*a*vA;gl_FragColor=vec4(o,max(o.r,max(o.g,o.b)));}`;

const CELL_VERT = `
uniform float uTime,uWobble;varying vec3 vN,vV,vP;${NOISE}
void main(){float n=noise(normal*1.7+uTime*.11)*uWobble;vec3 p=position*(1.+n);vP=position;
vec4 mv=modelViewMatrix*vec4(p,1.);vN=normalize(normalMatrix*normal);vV=normalize(-mv.xyz);gl_Position=projectionMatrix*mv;}`;
const MEMBRANE_FRAG = `
uniform float uTime,uPower,uAbsorb;uniform vec3 uMix;varying vec3 vN,vV,vP;${NOISE}
void main(){float f=1.-abs(dot(vN,vV));float n=noise(vP*3.1+uTime*.08);float v=1.-smoothstep(0.,.07,abs(n));
vec3 c=mix(vec3(.16,.84,.6),uMix,.35+.35*sin(vP.y*2.+uTime*.1));
float flash=(1.-uAbsorb)*uAbsorb*4.;
vec3 o=c*(pow(f,3.)*(.55+uPower*.5+flash*.5)+v*pow(f,1.4)*.13)*smoothstep(0.,.2,1.-f);gl_FragColor=vec4(o,max(o.r,max(o.g,o.b)));}`;
const CORE_FRAG = `
uniform float uTime,uPower,uAbsorb;uniform vec3 uMix;varying vec3 vN,vV,vP;${NOISE}
void main(){vec3 q=vP*4.2;float n=noise(q+uTime*.16)+.5*noise(q*2.1-uTime*.22);
float face=pow(max(dot(vN,vV),0.),1.5);float veins=pow(1.-min(abs(n)*2.2,1.),3.);
vec3 c=mix(vec3(.1,.62,.46),uMix,.45+n*.5);
float flash=(1.-uAbsorb)*uAbsorb*4.;
vec3 o=(c*(.28+veins*.8)+vec3(1.,.93,.8)*veins*.22)*face*(.3+uPower*.55+flash*.3);gl_FragColor=vec4(o,max(o.r,max(o.g,o.b)));}`;
const GLOW_VERT = `varying vec2 vU;void main(){vU=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
const GLOW_FRAG = `uniform float uPower,uAbsorb;uniform vec3 uMix;varying vec2 vU;
void main(){float d=length(vU);float flash=(1.-uAbsorb)*uAbsorb*4.;
float a=exp(-d*d*9.)*(.2+uPower*.36+flash*.2)+exp(-d*d*3.2)*.1*(.4+uPower);a*=smoothstep(1.,.6,d);
vec3 o=mix(vec3(.13,.7,.52),uMix,.5)*a;gl_FragColor=vec4(o,max(o.r,max(o.g,o.b)));}`;

export function createSphere(canvas: HTMLCanvasElement, still: boolean): Sphere {
	const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: false, powerPreference: 'low-power' });
	renderer.setClearColor(0, 0);
	const scene = new Scene();
	const camera = new PerspectiveCamera(36, 1, 0.1, 20);
	camera.position.z = 4.6;
	const world = new Group();
	scene.add(world);

	const shared = { uTime: { value: 4 }, uAbsorb: { value: 1 }, uPower: { value: 0 }, uMix: { value: new Color('#36d6a0') } };
	// światło dodaje się do tła strony: krycie rośnie razem z jasnością, a czerń zostaje przezroczysta
	const additive = { transparent: true, depthWrite: false, depthTest: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: OneFactor, blendDstAlpha: OneFactor, premultipliedAlpha: true };
	const junk: { dispose: () => void }[] = [];
	const keep = <T extends { dispose: () => void }>(x: T) => (junk.push(x), x);

	const glow = new Mesh(keep(new PlaneGeometry(4.4, 4.4)), keep(new ShaderMaterial({ ...additive, uniforms: shared, vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG })));
	glow.position.z = -0.6;
	scene.add(glow);
	world.add(new Mesh(keep(new IcosahedronGeometry(0.4, 12)), keep(new ShaderMaterial({ ...additive, uniforms: { ...shared, uWobble: { value: 0.28 } }, vertexShader: CELL_VERT, fragmentShader: CORE_FRAG }))));
	world.add(new Mesh(keep(new IcosahedronGeometry(1.14, 14)), keep(new ShaderMaterial({ ...additive, uniforms: { ...shared, uWobble: { value: 0.045 } }, vertexShader: CELL_VERT, fragmentShader: MEMBRANE_FRAG }))));

	// stały ziarnisty „los”, więc kula wygląda tak samo po każdym wejściu
	let seed = 7;
	const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
	const streams = STREAMS.map((s) => {
		const strands = Array.from({ length: STRANDS }, () => [(rnd() - 0.5) * 0.95, s.inner + rnd() * (1.07 - s.inner), rnd() * 6.283, 0.6 + rnd() * 0.8]);
		const strand = new Float32Array(COUNT * 4);
		const grain = new Float32Array(COUNT * 4);
		for (let i = 0; i < COUNT; i++) {
			strand.set(strands[i % STRANDS], i * 4);
			grain.set([rnd() * 6.283, (rnd() - 0.5) * 2, rnd(), rnd()], i * 4);
		}
		const g = keep(new BufferGeometry());
		g.setAttribute('position', new BufferAttribute(new Float32Array(COUNT * 3), 3));
		g.setAttribute('strand', new BufferAttribute(strand, 4));
		g.setAttribute('grain', new BufferAttribute(grain, 4));
		const uniforms = { ...shared, uFill: { value: 0 }, uSpeed: { value: s.speed }, uSize: { value: 8 }, uColor: { value: new Color(COLORS[s.key]) } };
		const points = new Points(g, keep(new ShaderMaterial({ ...additive, uniforms, vertexShader: STREAM_VERT, fragmentShader: STREAM_FRAG })));
		points.rotation.set(s.tilt[0], s.tilt[1], s.tilt[2]);
		points.frustumCulled = false;
		world.add(points);
		return { key: s.key, uniforms, g };
	});

	const now: Energy = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
	let goal: Energy = { ...now };
	let visible = true;
	let touched = performance.now();
	let raf = 0;
	let last = 0;
	let dead = false;
	const c = new Color();

	function apply(k: number) {
		for (const key of ['kcal', 'protein', 'carbs', 'fat'] as const) now[key] += (goal[key] - now[key]) * k;
		shared.uPower.value = now.kcal;
		for (const s of streams) s.uniforms.uFill.value = now[s.key];
		const sum = now.protein + now.carbs + now.fat;
		const mix = shared.uMix.value.setRGB(0, 0, 0);
		if (sum < 0.01) mix.set('#36d6a0');
		else for (const key of ['protein', 'carbs', 'fat'] as const) mix.add(c.set(COLORS[key]).multiplyScalar(now[key] / sum));
	}
	const draw = () => !dead && renderer.render(scene, camera);
	function frame(t: number) {
		raf = 0;
		if (dead || document.hidden || !visible || t - touched > IDLE_MS) return;
		raf = requestAnimationFrame(frame);
		if (t - last < 31) return;
		const dt = Math.min(0.1, (t - last) / 1000);
		last = t;
		shared.uTime.value += dt;
		world.rotation.y += dt * 0.07;
		if (shared.uAbsorb.value < 1) shared.uAbsorb.value = Math.min(1, shared.uAbsorb.value + dt / 2.4);
		apply(1 - Math.exp(-dt * 2.2));
		draw();
	}
	const run = () => {
		touched = performance.now();
		if (!still && !raf && !dead) raf = requestAnimationFrame(frame);
	};
	const seen = new IntersectionObserver(([e]) => ((visible = e.isIntersecting), visible && run()));
	seen.observe(canvas);
	const lost = (e: Event) => e.preventDefault();
	canvas.addEventListener('webglcontextlost', lost);
	canvas.addEventListener('webglcontextrestored', draw);
	document.addEventListener('visibilitychange', run);
	window.addEventListener('pointerdown', run, { passive: true });
	window.addEventListener('scroll', run, { passive: true });

	function resize() {
		const w = canvas.clientWidth;
		const h = canvas.clientHeight;
		if (!w || !h) return;
		const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
		renderer.setPixelRatio(dpr);
		renderer.setSize(w, h, false);
		camera.aspect = w / h;
		// cała błona zawsze mieści się w krótszym boku
		camera.position.z = 4.6 * Math.max(1, 0.98 / camera.aspect);
		camera.updateProjectionMatrix();
		const side = Math.min(w, h);
		for (const s of streams) {
			s.uniforms.uSize.value = (side * dpr) / 50;
			// mała kula dostaje mniej cząstek, inaczej zlewają się w biel
			s.g.setDrawRange(0, Math.round(COUNT * Math.min(1, side / 400)));
		}
		draw();
	}
	resize();
	run();
	return {
		set(e) {
			goal = { ...e };
			if (still) {
				apply(1);
				draw();
			} else run();
		},
		absorb() {
			if (still) return;
			shared.uAbsorb.value = 0;
			run();
		},
		resize,
		destroy() {
			dead = true;
			cancelAnimationFrame(raf);
			seen.disconnect();
			document.removeEventListener('visibilitychange', run);
			window.removeEventListener('pointerdown', run);
			window.removeEventListener('scroll', run);
			canvas.removeEventListener('webglcontextlost', lost);
			canvas.removeEventListener('webglcontextrestored', draw);
			junk.forEach((x) => x.dispose());
			renderer.dispose();
		}
	};
}
