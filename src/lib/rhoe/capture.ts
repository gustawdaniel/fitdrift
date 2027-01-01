/** Przygotowanie zdjęcia i nagrania przed wysłaniem. */
export interface Media {
	data: string;
	mimeType: string;
}

function base64(buf: ArrayBuffer): string {
	const bytes = new Uint8Array(buf);
	let bin = '';
	for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	return btoa(bin);
}

/** Zdjęcie do 1024 px (JPEG): modelowi wystarcza, a wysyłka trwa chwilę także na słabym zasięgu. */
export async function shrinkPhoto(file: File): Promise<Media> {
	try {
		const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
		const k = Math.min(1, 1024 / Math.max(bmp.width, bmp.height));
		const canvas = document.createElement('canvas');
		canvas.width = Math.round(bmp.width * k);
		canvas.height = Math.round(bmp.height * k);
		canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
		bmp.close();
		const url = canvas.toDataURL('image/jpeg', 0.85);
		return { data: url.slice(url.indexOf(',') + 1), mimeType: 'image/jpeg' };
	} catch {
		return { data: base64(await file.arrayBuffer()), mimeType: file.type || 'image/jpeg' };
	}
}

export function wav(samples: Float32Array, rate: number): ArrayBuffer {
	const out = new DataView(new ArrayBuffer(44 + samples.length * 2));
	const text = (at: number, s: string) => [...s].forEach((c, i) => out.setUint8(at + i, c.charCodeAt(0)));
	text(0, 'RIFF');
	out.setUint32(4, 36 + samples.length * 2, true);
	text(8, 'WAVEfmt ');
	out.setUint32(16, 16, true);
	out.setUint16(20, 1, true);
	out.setUint16(22, 1, true);
	out.setUint32(24, rate, true);
	out.setUint32(28, rate * 2, true);
	out.setUint16(32, 2, true);
	out.setUint16(34, 16, true);
	text(36, 'data');
	out.setUint32(40, samples.length * 2, true);
	samples.forEach((v, i) => out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 0x7fff, true));
	return out.buffer as ArrayBuffer;
}

/**
 * Nagranie głosu. Przeglądarki nagrywają różne formaty (ogg, webm, mp4), a model przyjmuje nie wszystkie,
 * dlatego zawsze wysyłamy WAV 16 kHz mono. Rozpoznawanie mowy w przeglądarce (Web Speech) odpada: Firefox go nie ma.
 */
export async function recordVoice(maxSeconds = 60): Promise<{ stop: () => void; cancel: () => void; result: Promise<Media | null> }> {
	const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
	const rec = new MediaRecorder(stream);
	const chunks: Blob[] = [];
	let dropped = false;
	const timer = setTimeout(() => stop(), maxSeconds * 1000);
	const stop = () => rec.state !== 'inactive' && rec.stop();
	rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
	const result = new Promise<Media | null>((resolve, reject) => {
		rec.onstop = async () => {
			clearTimeout(timer);
			stream.getTracks().forEach((t) => t.stop());
			if (dropped || !chunks.length) return resolve(null);
			const ctx = new AudioContext();
			try {
				const audio = await ctx.decodeAudioData(await new Blob(chunks, { type: rec.mimeType }).arrayBuffer());
				if (audio.duration < 0.4) return resolve(null);
				const offline = new OfflineAudioContext(1, Math.ceil(audio.duration * 16_000), 16_000);
				const src = offline.createBufferSource();
				src.buffer = audio;
				src.connect(offline.destination);
				src.start();
				const mono = await offline.startRendering();
				resolve({ data: base64(wav(mono.getChannelData(0), 16_000)), mimeType: 'audio/wav' });
			} catch (err) {
				reject(err);
			} finally {
				void ctx.close();
			}
		};
	});
	rec.start(500);
	return { stop, cancel: () => ((dropped = true), stop()), result };
}
