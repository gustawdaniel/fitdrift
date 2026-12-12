import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

// .env aplikacji ładowany raz (w produkcji zmienne mogą już być w środowisku)
const here = dirname(fileURLToPath(import.meta.url));
const envPath = resolve(here, '../../../.env');
if (existsSync(envPath)) {
	try {
		process.loadEnvFile(envPath);
	} catch {
		// zmienne mogą już być w środowisku
	}
}

// S3_BUCKET puste = zdjęcia nie są zapisywane (wpis i tak powstaje).
// Klucze w bazie są względne względem bucketu: `${S3_PHOTO_PREFIX}/<plik>`.
const S3_BUCKET = process.env.S3_BUCKET ?? '';
const S3_PHOTO_PREFIX = (process.env.S3_PHOTO_PREFIX || 'fitdrift/food-photos').replace(/^\/+|\/+$/g, '');
const S3_HOST = process.env.S3_HOST ?? '';
const S3_HOST_BUCKET = process.env.S3_HOST_BUCKET ?? '';
const S3_ACCESS_KEY = process.env.S3_ACCESS_KEY ?? '';
const S3_SECRET_KEY = process.env.S3_SECRET_KEY ?? '';

/**
 * Wrzuca zdjęcie na S3 (DigitalOcean Spaces) i zwraca klucz obiektu.
 * W kontenerze poświadczenia idą przez zmienne S3_* (s3cmd bez ~/.s3cfg);
 * lokalnie, gdy ich brak, s3cmd używa domyślnego ~/.s3cfg.
 */
/** Poświadczenia s3cmd ze zmiennych S3_* (bez nich s3cmd bierze ~/.s3cfg). */
function credentialArgs(): string[] {
	const args: string[] = [];
	if (S3_HOST) args.push(`--host=${S3_HOST}`);
	if (S3_HOST_BUCKET) args.push(`--host-bucket=${S3_HOST_BUCKET}`);
	if (S3_ACCESS_KEY) args.push(`--access_key=${S3_ACCESS_KEY}`);
	if (S3_SECRET_KEY) args.push(`--secret_key=${S3_SECRET_KEY}`);
	return args;
}

/** Usuwa zdjęcia (klucze jak z uploadPhoto) — przy usunięciu konta. */
export function deletePhotos(keys: string[]): void {
	if (!S3_BUCKET) return;
	const valid = keys.filter((k) => k.startsWith(`${S3_PHOTO_PREFIX}/`) && /^[\w.-]+$/.test(k.slice(S3_PHOTO_PREFIX.length + 1)));
	for (let i = 0; i < valid.length; i += 50) {
		const batch = valid.slice(i, i + 50).map((k) => `s3://${S3_BUCKET}/${k}`);
		execFileSync('s3cmd', ['del', ...credentialArgs(), ...batch], { stdio: 'pipe' });
	}
}

/** Zwraca klucz obiektu albo null, gdy S3 nie jest skonfigurowane (brak S3_BUCKET). */
export function uploadPhoto(buffer: Buffer, mimeType: string): string | null {
	if (!S3_BUCKET) return null;
	const ext = mimeType === 'image/png' ? 'png' : 'jpg';
	const name = `upload-${new Date().toISOString().slice(0, 10)}-${randomUUID()}.${ext}`;
	const dir = mkdtempSync(join(tmpdir(), 'fitdrift-'));
	const tmp = join(dir, name);
	writeFileSync(tmp, buffer);
	try {
		const args = ['put', '--acl-private', '--no-progress', ...credentialArgs(), tmp, `s3://${S3_BUCKET}/${S3_PHOTO_PREFIX}/${name}`];
		execFileSync('s3cmd', args, { stdio: 'pipe' });
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
	return `${S3_PHOTO_PREFIX}/${name}`;
}
