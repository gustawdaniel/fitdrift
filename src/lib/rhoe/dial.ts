/**
 * Tarcza energii rysowana na karcie graficznej (jeden prostokąt, bez biblioteki 3D).
 * Żeby telefon się nie grzał: najwyżej 1,5 piksela na punkt, ok. 30 klatek/s, pauza gdy karta jest ukryta,
 * tarcza poza ekranem albo nikt nie dotknął ekranu od minuty.
 */

import { createNeedle } from './needle';

/** Ułamki koła: ile zajmuje białko, węgle, tłuszcz i energia bez znanych makro. Razem 0..1. */
export type Slices = [number, number, number, number];
export interface Dial {
	/** `error` = o ile wskazówka może się wychylić, też jako ułamek koła */
	set: (s: Slices, error: number) => void;
	absorb: () => void;
	resize: () => void;
	destroy: () => void;
}
/** Promienie w jednostkach koła (1 = zewnętrzny brzeg wykresu); te same liczby ma podziałka w SVG. */
export const HUB = 0.65;
export const FACE = 1.34;

const IDLE_MS = 60_000;
const VERT = `attribute vec2 p;varying vec2 v;void main(){v=p*${(FACE + 0.06).toFixed(2)};gl_Position=vec4(p,0.,1.);}`;
const FRAG = `
precision highp float;
varying vec2 v;uniform float t,flash,px;uniform vec4 s;
const float TAU=6.2831853;
float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float a=0.,w=.5;for(int i=0;i<4;i++){a+=w*n(p);p=mat2(1.6,1.2,-1.2,1.6)*p;w*=.5;}return a;}
void main(){
	float r=length(v);
	float a=fract(atan(-v.x-1e-5,-v.y)/TAU+1.);    // 0 na dole, dalej zgodnie z zegarem
	float b1=s.x,b2=b1+s.y,b3=b2+s.z,b4=b3+s.w;
	float face=smoothstep(px,-px,r-${FACE.toFixed(2)});
	// w której części jesteśmy i jak daleko do jej brzegów
	float lo=0.,hi=1.;vec3 c=vec3(.10,.16,.16);float fuel=0.;
	if(a<b1){hi=b1;c=vec3(.10,.72,.95);fuel=1.;}
	else if(a<b2){lo=b1;hi=b2;c=vec3(1.,.56,.10);fuel=1.;}
	else if(a<b3){lo=b2;hi=b3;c=vec3(.53,.34,1.);fuel=1.;}
	else if(a<b4){lo=b3;hi=b4;c=vec3(.45,.60,.58);fuel=1.;}
	else lo=b4;
	float whole=step(.9995,hi-lo);
	float side=mix(min(sin(min((a-lo)*TAU,1.57)),sin(min((hi-a)*TAU,1.57)))*r,9.,whole);
	float d=min(min(r-${HUB.toFixed(2)},1.-r),side-.011);
	float in_=smoothstep(-px,px,d);
	// dym: dwa razy zawinięty szum, który wolno krąży po tarczy
	float sp=t*.05;vec2 q=mat2(cos(sp),sin(sp),-sin(sp),cos(sp))*v*1.7;
	vec2 w=vec2(fbm(q+t*.05),fbm(q+vec2(5.2,1.3)-t*.04));
	float f=fbm(q*1.3+w*2.2+vec2(0.,t*.03));
	float wisp=smoothstep(.28,.78,f);
	// szklana kostka: wypukły przekrój, światło z góry po lewej
	float bev=clamp(d/.13,0.,1.);float body=sqrt(1.-(1.-bev)*(1.-bev));
	vec2 dir=normalize(v+1e-5);
	float outer=step(1.-r,r-${HUB.toFixed(2)});
	vec2 tang=vec2(dir.y,-dir.x)*((a-lo)<(hi-a)?-1.:1.);
	vec2 nrm=(side-.011<min(r-${HUB.toFixed(2)},1.-r)?tang:mix(-dir,dir,outer))*(1.-bev);
	float light=dot(nrm,normalize(vec2(-.5,.86)));
	vec3 deep=c*c*.34;
	vec3 gel=mix(deep,c,.25+.75*wisp)*(.55+.5*body)+c*c*pow(wisp,3.)*.55;
	gel+=mix(c,vec3(1.),.55)*pow(wisp*smoothstep(.45,.8,w.x),2.)*.6;
	gel*=1.+max(light,-.55)*.6+flash*.55;
	gel+=mix(c,vec3(1.),.6)*exp(-max(d,0.)*70.)*(.28+.6*max(light,0.));
	gel+=vec3(1.)*pow(max(light,0.),5.)*smoothstep(0.,.03,d)*.55;
	// iskry niesione w dymie
	vec2 g=v*15.+w*3.+vec2(0.,-t*.22);vec2 id=floor(g),o=fract(g)-.5-(vec2(h(id),h(id+9.1))-.5)*.34;
	float sz=h(id+3.3);
	float spark=step(.58,sz)*exp(-dot(o,o)*mix(190.,58.,h(id+5.)))*(.45+.55*sin(t*1.3+sz*60.));
	gel+=mix(c,vec3(1.),.65)*max(spark,0.)*(.75+flash);
	// pusta część baku: ciemne szkło z resztką pary
	vec3 empty=vec3(.022,.040,.038)+vec3(.05,.10,.088)*wisp*wisp*.55+vec3(.40,.62,.55)*exp(-max(d,0.)*85.)*(.10+.25*max(light,0.));
	vec3 dial=vec3(.012,.021,.021)+vec3(.03,.06,.052)*smoothstep(.9,${FACE.toFixed(2)},r)*.6;
	// blask paliwa na tarczy i na środku
	float near=exp(-max(r-1.,0.)*9.)*step(1.,r)+exp(-max(${HUB.toFixed(2)}-r,0.)*11.)*step(r,${HUB.toFixed(2)});
	dial+=c*fuel*near*(.24+flash*.25)*smoothstep(-.02,.06,side);
	vec3 col=mix(dial,mix(empty,gel,fuel),in_);
	// obręcz: cienki metal z czerwonym światłem na górze
	float rim=exp(-pow((r-${(FACE - 0.012).toFixed(3)})/.010,2.));
	vec3 lit=mix(vec3(1.,.05,.12),vec3(1.,.24,.32),smoothstep(-.7,.8,v.x));
	// nad makrami obręcz bierze ich kolor, z miękkim przejściem w czerwień
	float eaten=fuel*smoothstep(0.,.04,a)*smoothstep(0.,.04,b4-a);
	col+=rim*mix(vec3(.26,.25,.25)+lit*pow(max(dir.y*.5+.5,0.),3.)*1.1,c*.9+.1,eaten);
	col+=exp(-pow((r-${(HUB - 0.022).toFixed(3)})/.007,2.))*(vec3(.18,.165,.165)+lit*max(dir.y,0.)*.35);
	// wskazówka na końcu zjedzonej części
	float na=b4*TAU;vec2 dn=-vec2(sin(na),cos(na));
	float along=dot(v,dn),off=abs(dot(v,vec2(dn.y,-dn.x)));
	float span=smoothstep(${(HUB - 0.05).toFixed(2)},${(HUB - 0.03).toFixed(2)},along)*smoothstep(1.13,1.11,along);
	float wid=mix(.024,.009,(along-${HUB.toFixed(2)})/.6);
	col=mix(col,vec3(1.,.05,.12),span*smoothstep(wid+px,wid-px,off));col+=vec3(1.,.50,.56)*span*smoothstep(wid*.45+px,wid*.45-px,off)*.6;
	col+=vec3(1.,.03,.08)*span*exp(-off*20.)*.7;
	// odblask szyby
	float sheen=smoothstep(.10,-.5,v.x*.55-v.y*.8+.62+.18*v.x*v.x)*smoothstep(1.3,.9,r);
	col+=vec3(.8,.95,.92)*sheen*.045;
	gl_FragColor=vec4(col*face,face*.96);
}`;

export function createDial(canvas: HTMLCanvasElement, still: boolean): Dial {
	const gl = canvas.getContext('webgl', { alpha: true, antialias: false, powerPreference: 'low-power' })!;
	if (!gl) throw new Error('WebGL niedostępny');
	let at: Record<'t' | 'flash' | 'px' | 's', WebGLUniformLocation | null>;
	function setup() {
		const prog = gl.createProgram()!;
		for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
			const sh = gl.createShader(type)!;
			gl.shaderSource(sh, src);
			gl.compileShader(sh);
			gl.attachShader(prog, sh);
		}
		gl.linkProgram(prog);
		if (!gl.getProgramParameter(prog, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`Shader: ${gl.getProgramInfoLog(prog)}`);
		gl.useProgram(prog);
		gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
		gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
		const p = gl.getAttribLocation(prog, 'p');
		gl.enableVertexAttribArray(p);
		gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
		at = { t: gl.getUniformLocation(prog, 't'), flash: gl.getUniformLocation(prog, 'flash'), px: gl.getUniformLocation(prog, 'px'), s: gl.getUniformLocation(prog, 's') };
	}
	setup();

	// przy pierwszym pokazaniu wskazówka rusza od zera, jak po przekręceniu kluczyka
	const now: Slices = [0, 0, 0, 0];
	let goal: Slices = [0, 0, 0, 0];
	const shake = createNeedle();
	let error = 0;
	let range = 0;
	let offset = 0;
	let time = 20;
	let burst = 1;
	let visible = true;
	let touched = performance.now();
	let raf = 0;
	let last = 0;
	let dead = false;

	function draw() {
		if (dead || gl.isContextLost()) return;
		gl.uniform1f(at.t, time);
		gl.uniform1f(at.flash, (1 - burst) * burst * 4);
		gl.uniform1f(at.px, (FACE * 2.1) / canvas.width);
		// makra rozciągają się razem ze wskazówką, więc ich proporcje zostają
		const sum = now[0] + now[1] + now[2] + now[3];
		const k = sum > 0 ? Math.min(1, Math.max(0, sum + offset)) / sum : 1;
		gl.uniform4f(at.s, now[0] * k, now[1] * k, now[2] * k, now[3] * k);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
	}
	function frame(ms: number) {
		raf = 0;
		if (dead || document.hidden || !visible || ms - touched > IDLE_MS) return;
		raf = requestAnimationFrame(frame);
		if (ms - last < 31) return;
		const dt = Math.min(0.1, (ms - last) / 1000);
		last = ms;
		time += dt;
		burst = Math.min(1, burst + dt / 1.8);
		const k = 1 - Math.exp(-dt * 3);
		goal.forEach((g, i) => (now[i] += (g - now[i]) * k));
		range += (error - range) * k;
		offset = shake(dt) * range;
		draw();
	}
	const run = () => {
		touched = performance.now();
		if (!still && !raf && !dead) raf = requestAnimationFrame(frame);
	};
	const seen = new IntersectionObserver(([e]) => ((visible = e.isIntersecting), visible && run()));
	seen.observe(canvas);
	const lost = (e: Event) => e.preventDefault();
	const restored = () => (setup(), resize());
	canvas.addEventListener('webglcontextlost', lost);
	canvas.addEventListener('webglcontextrestored', restored);
	document.addEventListener('visibilitychange', run);
	window.addEventListener('pointerdown', run, { passive: true });
	window.addEventListener('scroll', run, { passive: true });

	function resize() {
		const size = Math.round(canvas.clientWidth * Math.min(window.devicePixelRatio || 1, 1.5));
		if (!size) return;
		canvas.width = canvas.height = size;
		gl.viewport(0, 0, size, size);
		draw();
	}
	resize();
	run();
	return {
		set(s, e) {
			goal = [...s];
			error = e;
			if (still) {
				goal.forEach((g, i) => (now[i] = g));
				draw();
			} else run();
		},
		absorb() {
			if (still) return;
			burst = 0;
			run();
		},
		resize,
		destroy() {
			dead = true;
			cancelAnimationFrame(raf);
			seen.disconnect();
			canvas.removeEventListener('webglcontextlost', lost);
			canvas.removeEventListener('webglcontextrestored', restored);
			document.removeEventListener('visibilitychange', run);
			window.removeEventListener('pointerdown', run);
			window.removeEventListener('scroll', run);
			gl.getExtension('WEBGL_lose_context')?.loseContext();
		}
	};
}
