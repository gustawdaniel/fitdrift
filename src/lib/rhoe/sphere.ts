/**
 * Energia dnia jako żelowa kapsułka: trzy komory (białko, węgle, tłuszcz) pęcznieją i jaśnieją w miarę jedzenia.
 * Ruch liczy karta graficzna. Żeby telefon się nie grzał: najwyżej 1,5 piksela na punkt, ok. 30 klatek/s,
 * pauza gdy karta jest ukryta, kapsułka poza ekranem albo nikt nie dotknął ekranu od minuty.
 */
import { BufferAttribute, BufferGeometry, Color, CustomBlending, Group, IcosahedronGeometry, Mesh, OneFactor, OneMinusSrcAlphaFactor, PerspectiveCamera, PlaneGeometry, Points, Scene, ShaderMaterial, WebGLRenderer } from 'three';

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
/** komory leżą jak w kapsułce do prania: trzy krople zawinięte wokół środka */
const CHAMBERS = [
	{ key: 'protein', turn: 2.45 },
	{ key: 'carbs', turn: 0.35 },
	{ key: 'fat', turn: 4.54 }
] as const;
const COUNT = 420;
const IDLE_MS = 60_000;

const NOISE = `
vec3 h3(vec3 p){p=vec3(dot(p,vec3(127.1,311.7,74.7)),dot(p,vec3(269.5,183.3,246.1)),dot(p,vec3(113.5,271.9,124.6)));return -1.+2.*fract(sin(p)*43758.5453);}
float noise(vec3 p){vec3 i=floor(p),f=fract(p),u=f*f*(3.-2.*f);
return mix(mix(mix(dot(h3(i),f),dot(h3(i+vec3(1,0,0)),f-vec3(1,0,0)),u.x),mix(dot(h3(i+vec3(0,1,0)),f-vec3(0,1,0)),dot(h3(i+vec3(1,1,0)),f-vec3(1,1,0)),u.x),u.y),
mix(mix(dot(h3(i+vec3(0,0,1)),f-vec3(0,0,1)),dot(h3(i+vec3(1,0,1)),f-vec3(1,0,1)),u.x),mix(dot(h3(i+vec3(0,1,1)),f-vec3(0,1,1)),dot(h3(i+vec3(1,1,1)),f-vec3(1,1,1)),u.x),u.y),u.z);}`;

// wspólny kształt komory: punkt z kuli jednostkowej → zawinięta kropla żelu
const SHAPE = `
uniform float uTime,uFill,uTurn,uAbsorb;
vec3 shape(vec3 p){
	float full=min(uFill,1.15);
	float k=.8+.2*full;
	float flash=(1.-uAbsorb)*uAbsorb*4.;
	vec3 q=p*vec3(.57,.54,.44)*k*(1.+flash*.05);
	q*=1.+.035*sin(p.y*3.+uTime*.7+uTurn)+.03*sin(p.x*4.-uTime*.5+uTurn*2.);
	q.x+=.545;
	float r=length(q.xy);
	float a=atan(q.y,q.x)+uTurn+(r-.5)*1.05;
	return vec3(cos(a)*r,sin(a)*r,q.z);
}`;
const GEL_VERT = `
varying vec3 vN,vV,vP;${SHAPE}
void main(){
	vec3 n=normalize(position);
	vec3 t=normalize(abs(n.y)>.9?cross(n,vec3(1,0,0)):cross(n,vec3(0,1,0)));
	vec3 u=cross(n,t);
	vec3 p=shape(n),a=shape(normalize(n+t*.02)),b=shape(normalize(n+u*.02));
	vec4 mv=modelViewMatrix*vec4(p,1.);
	vN=normalize(normalMatrix*cross(a-p,b-p));vV=normalize(-mv.xyz);vP=n;
	gl_Position=projectionMatrix*mv;
}`;
const GEL_FRAG = `
uniform vec3 uColor;uniform float uTime,uFill,uTurn,uAbsorb;varying vec3 vN,vV,vP;${NOISE}
void main(){
	vec3 N=normalize(vN),V=normalize(vV);
	float f=max(dot(N,V),0.);
	float swirl=noise(vec3(vP.xy*1.5+vec2(uTurn,uTime*.05),vP.z+uTime*.07)+noise(vP*1.8-uTime*.04)*1.4);
	vec3 deep=uColor*uColor*.5;
	vec3 c=mix(deep,uColor,smoothstep(-.35,.45,swirl+f*.25));
	// światło wchodzi z góry i zbiera się w żelu po przeciwnej stronie
	c+=uColor*pow(max(dot(N,normalize(vec3(.45,-.75,.35))),0.),2.)*.55;
	float flash=(1.-uAbsorb)*uAbsorb*4.;
	c*=.62+.38*min(uFill,1.)+flash*.25;
	vec3 H=normalize(normalize(vec3(-.45,.8,.75))+V);
	float gloss=pow(max(dot(N,H),0.),90.)*.95+pow(max(dot(N,H),0.),14.)*.16;
	float rim=pow(1.-f,3.);
	float a=mix(.9,.7,rim)*smoothstep(0.,.16,f);
	gl_FragColor=vec4((c+rim*uColor*.5)*a+gloss*vec3(1.,.98,.94),a);
}`;
const GRAIN_VERT = `
attribute vec4 grain; // losy: faza, wysokość, kolejność, wielkość
uniform float uSize;varying float vA;${SHAPE}
void main(){
	float h=fract(grain.y+uTime*.012*(.5+grain.w));
	vec3 s=position;s.y=h*2.-1.;s.xz*=sqrt(max(0.,1.-s.y*s.y));
	s.x+=.06*sin(uTime*.4+grain.x);
	vec3 p=shape(s*.88);p.z+=.02;
	float fly=0.;
	if(uAbsorb<1.){
		float t=clamp(uAbsorb*1.9-grain.z*.9,0.,1.);t=t*t*(3.-2.*t);
		vec3 from=vec3((grain.w-.5)*.9,-2.1,.4)+vec3(sin(t*6.+grain.x)*.2,0.,cos(t*6.+grain.x)*.2)*(1.-t);
		p=mix(from,p,t);fly=(1.-t)*t*4.;
	}
	vec4 mv=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*mv;
	float on=step(grain.z,.25+.75*min(uFill,1.));
	vA=on*(.35+.3*sin(uTime*.8+grain.x*3.))*sin(h*3.1416)+fly*.6;
	gl_PointSize=uSize*(.35+grain.w*grain.w*1.5)*(4.2/-mv.z);
}`;
const GRAIN_FRAG = `
uniform vec3 uColor;varying float vA;
void main(){float d=length(gl_PointCoord-.5)*2.;float a=pow(max(0.,1.-d),1.8)*vA;
gl_FragColor=vec4(mix(uColor,vec3(1.),.55)*a,a*.25);}`;

// folia: poduszka ze spłaszczonym, zgrzanym brzegiem
const FILM_VERT = `
uniform float uTime;varying vec3 vN,vV,vP;
vec3 film(vec3 n){
	float a=atan(n.y,n.x);float flat_=length(n.xy);
	float r=1.1+.035*cos(a*3.+.6)+.012*sin(a*2.+uTime*.35);
	float seam=smoothstep(.9,1.,flat_);
	return vec3(n.xy*(r+seam*(.1+.008*sin(a*46.))),n.z*.6*(1.+.02*sin(uTime*.5+n.x*3.)));
}
void main(){
	vec3 n=normalize(position);
	vec3 t=normalize(abs(n.y)>.9?cross(n,vec3(1,0,0)):cross(n,vec3(0,1,0)));
	vec3 u=cross(n,t);vec3 p=film(n),a=film(normalize(n+t*.015)),b=film(normalize(n+u*.015));
	vec4 mv=modelViewMatrix*vec4(p,1.);vN=normalize(normalMatrix*cross(a-p,b-p));vV=normalize(-mv.xyz);vP=n;
	gl_Position=projectionMatrix*mv;
}`;
const FILM_FRAG = `
uniform float uTime,uPower,uAbsorb;uniform vec3 uMix;varying vec3 vN,vV,vP;${NOISE}
void main(){
	vec3 N=normalize(vN),V=normalize(vV);float f=max(dot(N,V),0.);
	float crease=noise(vec3(atan(vP.y,vP.x)*5.,length(vP.xy)*1.5,2.))*smoothstep(.55,.95,length(vP.xy));
	N=normalize(N+crease*.35);
	vec3 H1=normalize(normalize(vec3(-.5,.85,.7))+V),H2=normalize(normalize(vec3(.75,-.35,.6))+V);
	float gloss=pow(max(dot(N,H1),0.),70.)*.5+pow(max(dot(N,H1),0.),7.)*.03+pow(max(dot(N,H2),0.),60.)*.2;
	float rim=pow(1.-f,2.2);
	float flash=(1.-uAbsorb)*uAbsorb*4.;
	vec3 c=mix(vec3(.72,.98,.92),uMix,.4)*rim*(.34+uPower*.2+flash*.3)+gloss*vec3(1.,.99,.96);
	float edge=smoothstep(0.,.12,f);
	gl_FragColor=vec4(c*edge,(rim*.16+gloss*.5)*edge);
}`;
const GLOW_VERT = `varying vec2 vU;void main(){vU=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
const GLOW_FRAG = `uniform float uPower,uAbsorb;uniform vec3 uMix;varying vec2 vU;
void main(){float d=length(vU);float flash=(1.-uAbsorb)*uAbsorb*4.;
float a=exp(-d*d*4.5)*(.1+uPower*.16+flash*.12)*smoothstep(1.,.6,d);
gl_FragColor=vec4(mix(vec3(.13,.7,.52),uMix,.6)*a,a*.3);}`;

export function createSphere(canvas: HTMLCanvasElement, still: boolean): Sphere {
	const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: false, powerPreference: 'low-power' });
	renderer.setClearColor(0, 0);
	const scene = new Scene();
	const camera = new PerspectiveCamera(36, 1, 0.1, 20);
	camera.position.z = 4.6;
	const world = new Group();
	scene.add(world);

	const shared = { uTime: { value: 4 }, uAbsorb: { value: 1 }, uPower: { value: 0 }, uMix: { value: new Color('#36d6a0') } };
	// wynik shaderów jest przemnożony przez krycie, więc żel zakrywa tło, a blask tylko się do niego dodaje
	const over = { transparent: true, depthWrite: false, depthTest: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: OneFactor, blendDstAlpha: OneMinusSrcAlphaFactor, premultipliedAlpha: true };
	const junk: { dispose: () => void }[] = [];
	const keep = <T extends { dispose: () => void }>(x: T) => (junk.push(x), x);

	const glow = new Mesh(keep(new PlaneGeometry(4.6, 4.6)), keep(new ShaderMaterial({ ...over, uniforms: shared, vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG })));
	glow.position.z = -0.8;
	scene.add(glow);

	// stały „los”, więc kapsułka wygląda tak samo po każdym wejściu
	let seed = 7;
	const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
	const blob = keep(new IcosahedronGeometry(1, 18));
	const chambers = CHAMBERS.map((s, i) => {
		const uniforms = { ...shared, uFill: { value: 0 }, uTurn: { value: s.turn }, uSize: { value: 8 }, uColor: { value: new Color(COLORS[s.key]) } };
		const gel = new Mesh(blob, keep(new ShaderMaterial({ ...over, uniforms, vertexShader: GEL_VERT, fragmentShader: GEL_FRAG })));
		const pos = new Float32Array(COUNT * 3);
		const grain = new Float32Array(COUNT * 4);
		for (let n = 0; n < COUNT; n++) {
			const a = rnd() * 6.283;
			const r = Math.sqrt(rnd());
			pos.set([Math.cos(a) * r, 0, Math.sin(a) * r], n * 3);
			grain.set([rnd() * 6.283, rnd(), rnd(), rnd()], n * 4);
		}
		const g = keep(new BufferGeometry());
		g.setAttribute('position', new BufferAttribute(pos, 3));
		g.setAttribute('grain', new BufferAttribute(grain, 4));
		const points = new Points(g, keep(new ShaderMaterial({ ...over, uniforms, vertexShader: GRAIN_VERT, fragmentShader: GRAIN_FRAG })));
		gel.frustumCulled = points.frustumCulled = false;
		gel.renderOrder = 1 + i;
		points.renderOrder = 5;
		world.add(gel, points);
		return { key: s.key, uniforms };
	});
	const film = new Mesh(blob, keep(new ShaderMaterial({ ...over, uniforms: shared, vertexShader: FILM_VERT, fragmentShader: FILM_FRAG })));
	film.frustumCulled = false;
	film.renderOrder = 9;
	world.add(film);
	/** kapsułka kołysze się, zamiast się obracać: komory są zawsze widoczne z przodu */
	const sway = () => {
		const t = shared.uTime.value;
		world.rotation.set(-0.16 + Math.sin(t * 0.31) * 0.12, Math.sin(t * 0.23) * 0.26, Math.sin(t * 0.17) * 0.1);
	};
	sway();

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
		for (const s of chambers) s.uniforms.uFill.value = now[s.key];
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
		sway();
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
		// cała folia zawsze mieści się w krótszym boku
		camera.position.z = 4.6 * Math.max(1, 0.98 / camera.aspect);
		camera.updateProjectionMatrix();
		for (const s of chambers) s.uniforms.uSize.value = (Math.min(w, h) * dpr) / 46;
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
