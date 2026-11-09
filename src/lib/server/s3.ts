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

const BUCKET_PREFIX = 's3://preciselab/fitdrift/food-photos';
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
	const valid = keys.filter((k) => /^fitdrift\/food-photos\/[\w.-]+$/.test(k));
	for (let i = 0; i < valid.length; i += 50) {
		const batch = valid.slice(i, i + 50).map((k) => `s3://preciselab/${k}`);
		execFileSync('s3cmd', ['del', ...credentialArgs(), ...batch], { stdio: 'pipe' });
	}
}

export function uploadPhoto(buffer: Buffer, mimeType: string): string {
	const ext = mimeType === 'image/png' ? 'png' : 'jpg';
	const name = `upload-${new Date().toISOString().slice(0, 10)}-${randomUUID()}.${ext}`;
	const dir = mkdtempSync(join(tmpdir(), 'fitdrift-'));
	const tmp = join(dir, name);
	writeFileSync(tmp, buffer);
	try {
		const args = ['put', '--acl-private', '--no-progress', ...credentialArgs(), tmp, `${BUCKET_PREFIX}/${name}`];
		execFileSync('s3cmd', args, { stdio: 'pipe' });
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
	return `fitdrift/food-photos/${name}`;
}
