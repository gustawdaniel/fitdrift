/** Rozpoznaje format wyłącznie po sygnaturze binarnej (magic bytes) — nie ufa deklaracji MIME klienta. */
export function sniffMime(b64: string): string | null {
	if (b64.startsWith('/9j/')) return 'image/jpeg';
	if (b64.startsWith('iVBORw0KGgo')) return 'image/png';
	const head = Buffer.from(b64.slice(0, 32), 'base64').toString('latin1');
	if (head.slice(0, 4) === 'RIFF' && head.slice(8, 12) === 'WEBP') return 'image/webp';
	// nagranie głosu z nowego widoku
	if (head.slice(0, 4) === 'RIFF' && head.slice(8, 12) === 'WAVE') return 'audio/wav';
	// HEIC/HEIF: bajty 4-11 = "ftypheic" / "ftypmif1" itd.
	if (head.slice(4, 8) === 'ftyp' && /^(heic|heix|hevc|hevx|mif1|msf1)/.test(head.slice(8, 12))) return 'image/heic';
	return null;
}
