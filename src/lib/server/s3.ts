import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { writeFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);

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
export const S3_PHOTO_PREFIX = (process.env.S3_PHOTO_PREFIX || 'fitdrift/food-photos').replace(/^\/+|\/+$/g, '');
const S3_HOST = process.env.S3_HOST ?? '';
const S3_HOST_BUCKET = process.env.S3_HOST_BUCKET ?? '';
const S3_ACCESS_KEY = process.env.S3_ACCESS_KEY ?? '';
const S3_SECRET_KEY = process.env.S3_SECRET_KEY ?? '';

const SAFE_KEY_TAIL = /^[\w.-]+$/;

/** Czy klucz S3 należy do wskazanego użytkownika (nowy format `u<id>-upload-...`). */
export function isUserPhotoKey(key: string, userId: number): boolean {
	const prefix = `${S3_PHOTO_PREFIX}/u${userId}-`;
	return key.startsWith(prefix) && SAFE_KEY_TAIL.test(key.slice(S3_PHOTO_PREFIX.length + 1));
}

/**
 * Zapisuje tymczasowy plik konfiguracyjny s3cmd (mode 0600) — sekrety nie trafiają do /proc/<pid>/cmdline.
 * Gdy zmienne S3_* nie są ustawione (lokalny dev), zwraca pustą tablicę (s3cmd użyje ~/.s3cfg).
 */
function configArgs(dir: string): string[] {
	if (!S3_HOST && !S3_HOST_BUCKET && !S3_ACCESS_KEY && !S3_SECRET_KEY) return [];
	const lines = ['[default]', 'use_https = True'];
	if (S3_HOST) lines.push(`host_base = ${S3_HOST}`);
	if (S3_HOST_BUCKET) lines.push(`host_bucket = ${S3_HOST_BUCKET}`);
	if (S3_ACCESS_KEY) lines.push(`access_key = ${S3_ACCESS_KEY}`);
	if (S3_SECRET_KEY) lines.push(`secret_key = ${S3_SECRET_KEY}`);
	const cfg = join(dir, 's3cfg');
	writeFileSync(cfg, `${lines.join('\n')}\n`, { mode: 0o600 });
	return ['-c', cfg];
}

/** Usuwa zdjęcia (klucze jak z uploadPhoto) — przy usunięciu konta. */
export async function deletePhotos(keys: string[]): Promise<void> {
	if (!S3_BUCKET) return;
	const valid = keys.filter(
		(k) => k.startsWith(`${S3_PHOTO_PREFIX}/`) && SAFE_KEY_TAIL.test(k.slice(S3_PHOTO_PREFIX.length + 1))
	);
	if (!valid.length) return;
	const dir = mkdtempSync(join(tmpdir(), 'fitdrift-s3-'));
	try {
		const cfg = configArgs(dir);
		for (let i = 0; i < valid.length; i += 50) {
			const batch = valid.slice(i, i + 50).map((k) => `s3://${S3_BUCKET}/${k}`);
			await execFileAsync('s3cmd', [...cfg, 'del', ...batch], { timeout: 30_000 });
		}
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

/** Zwraca klucz obiektu albo null, gdy S3 nie jest skonfigurowane (brak S3_BUCKET). */
export async function uploadPhoto(buffer: Buffer, mimeType: string, userId?: number): Promise<string | null> {
	if (!S3_BUCKET) return null;
	const ext = mimeType === 'image/png' ? 'png' : 'jpg';
	const ownerPrefix = userId != null ? `u${userId}-` : '';
	const name = `${ownerPrefix}upload-${new Date().toISOString().slice(0, 10)}-${randomUUID()}.${ext}`;
	const dir = mkdtempSync(join(tmpdir(), 'fitdrift-'));
	const tmp = join(dir, name);
	writeFileSync(tmp, buffer, { mode: 0o600 });
	try {
		const args = [
			...configArgs(dir),
			'put',
			'--acl-private',
			'--no-progress',
			tmp,
			`s3://${S3_BUCKET}/${S3_PHOTO_PREFIX}/${name}`
		];
		await execFileAsync('s3cmd', args, { timeout: 30_000 });
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
	return `${S3_PHOTO_PREFIX}/${name}`;
}
