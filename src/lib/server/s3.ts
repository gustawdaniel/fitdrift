import { execFile } from 'node:child_process';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { writeFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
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
const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/** Czy klucz ma bezpieczny format `${S3_PHOTO_PREFIX}/<plik>`. */
export function isPhotoKey(key: string): boolean {
	return key.startsWith(`${S3_PHOTO_PREFIX}/`) && SAFE_KEY_TAIL.test(key.slice(S3_PHOTO_PREFIX.length + 1));
}

/** Czy klucz S3 należy do wskazanego użytkownika (nowy format `u<id>-upload-...`). */
export function isUserPhotoKey(key: string, userId: number): boolean {
	const prefix = `${S3_PHOTO_PREFIX}/u${userId}-`;
	return key.startsWith(prefix) && SAFE_KEY_TAIL.test(key.slice(S3_PHOTO_PREFIX.length + 1));
}

const sha256Hex = (data: string) => createHash('sha256').update(data).digest('hex');
const hmac = (key: string | Buffer, data: string) => createHmac('sha256', key).update(data).digest();

/** Podpisane żądanie GET (AWS SigV4) dla prywatnego obiektu na S3 / DigitalOcean Spaces. */
export function signedGetRequest(
	key: string,
	cfg: { bucket: string; host: string; hostBucket?: string; accessKey: string; secretKey: string; region?: string },
	now = new Date()
): { url: string; headers: Record<string, string> } {
	const host = cfg.hostBucket ? cfg.hostBucket.replace('%(bucket)s', cfg.bucket) : `${cfg.bucket}.${cfg.host}`;
	const region = cfg.region || cfg.host.split('.')[0] || 'us-east-1';
	const encodedPath = key
		.split('/')
		.map((s) => encodeURIComponent(s))
		.join('/');
	const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
	const dateStamp = amzDate.slice(0, 8);
	const canonicalHeaders = `host:${host}\nx-amz-content-sha256:${EMPTY_SHA256}\nx-amz-date:${amzDate}\n`;
	const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
	const canonicalRequest = `GET\n/${encodedPath}\n\n${canonicalHeaders}\n${signedHeaders}\n${EMPTY_SHA256}`;
	const scope = `${dateStamp}/${region}/s3/aws4_request`;
	const stringToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${scope}\n${sha256Hex(canonicalRequest)}`;
	const kDate = hmac(`AWS4${cfg.secretKey}`, dateStamp);
	const kRegion = hmac(kDate, region);
	const kService = hmac(kRegion, 's3');
	const kSigning = hmac(kService, 'aws4_request');
	const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex');
	return {
		url: `https://${host}/${encodedPath}`,
		headers: {
			'x-amz-content-sha256': EMPTY_SHA256,
			'x-amz-date': amzDate,
			Authorization: `AWS4-HMAC-SHA256 Credential=${cfg.accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`
		}
	};
}

/** Pobiera prywatne zdjęcie z S3 (SigV4 GET). Zwraca null, gdy brak S3 lub obiektu. */
export async function getPhoto(key: string): Promise<{ body: Buffer; contentType: string } | null> {
	const bucket = process.env.S3_BUCKET ?? S3_BUCKET;
	const host = process.env.S3_HOST ?? S3_HOST;
	const hostBucket = process.env.S3_HOST_BUCKET ?? S3_HOST_BUCKET;
	const accessKey = process.env.S3_ACCESS_KEY ?? S3_ACCESS_KEY;
	const secretKey = process.env.S3_SECRET_KEY ?? S3_SECRET_KEY;
	if (!bucket || !host || !accessKey || !secretKey || !isPhotoKey(key)) return null;
	const req = signedGetRequest(key, { bucket, host, hostBucket, accessKey, secretKey, region: process.env.S3_REGION });
	const res = await fetch(req.url, { headers: req.headers, signal: AbortSignal.timeout(15_000) });
	if (!res.ok) return null;
	const len = Number(res.headers.get('content-length') ?? 0);
	if (len > MAX_PHOTO_BYTES) return null;
	const body = Buffer.from(await res.arrayBuffer());
	if (!body.length || body.length > MAX_PHOTO_BYTES) return null;
	const rawMime = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
	const fallback = key.endsWith('.png') ? 'image/png' : key.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
	const contentType = ALLOWED_IMAGE_MIMES.has(rawMime) ? rawMime : fallback;
	return { body, contentType };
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
