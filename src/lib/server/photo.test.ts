import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, insertFoodLog } from './db';
import { isPhotoKey, signedGetRequest } from './s3';
import { GET } from '../../routes/api/meals/[id]/photo/+server';

let uid1: number;
let uid2: number;

beforeEach(() => {
	expect(process.env.FITDRIFT_DB).toBe(':memory:');
	const d = db();
	for (const t of ['users', 'food_logs']) d.exec(`DELETE FROM ${t}`);
	const now = new Date().toISOString();
	uid1 = Number(d.prepare('INSERT INTO users (google_sub, email, name, created_at) VALUES (?, ?, ?, ?)').run('sub-p1', 'p1@example.com', 'P1', now).lastInsertRowid);
	uid2 = Number(d.prepare('INSERT INTO users (google_sub, email, name, created_at) VALUES (?, ?, ?, ?)').run('sub-p2', 'p2@example.com', 'P2', now).lastInsertRowid);
	process.env.S3_BUCKET = 'testbucket';
	process.env.S3_HOST = 'fra1.digitaloceanspaces.com';
	process.env.S3_HOST_BUCKET = 'testbucket.fra1.digitaloceanspaces.com';
	process.env.S3_ACCESS_KEY = 'AKIA_TEST';
	process.env.S3_SECRET_KEY = 'SECRET_TEST';
});

afterEach(() => {
	vi.restoreAllMocks();
	delete process.env.S3_BUCKET;
	delete process.env.S3_HOST;
	delete process.env.S3_HOST_BUCKET;
	delete process.env.S3_ACCESS_KEY;
	delete process.env.S3_SECRET_KEY;
});

describe('S3 photo viewing', () => {
	it('waliduje klucze zdjęć przed path traversal', () => {
		expect(isPhotoKey('fitdrift/food-photos/u1-upload-2027-01-01-abc.jpg')).toBe(true);
		expect(isPhotoKey('fitdrift/food-photos/../secret.txt')).toBe(false);
		expect(isPhotoKey('fitdrift/food-photos/sub/file.jpg')).toBe(false);
		expect(isPhotoKey('other/prefix/u1.jpg')).toBe(false);
	});

	it('generuje poprawny nagłówek AWS SigV4 dla Spaces', () => {
		const req = signedGetRequest(
			'fitdrift/food-photos/u1-test.jpg',
			{
				bucket: 'preciselab',
				host: 'fra1.digitaloceanspaces.com',
				hostBucket: 'preciselab.fra1.digitaloceanspaces.com',
				accessKey: 'AKIAEXAMPLE',
				secretKey: 'SECRETEXAMPLE'
			},
			new Date('2027-01-01T12:00:00Z')
		);
		expect(req.url).toBe('https://preciselab.fra1.digitaloceanspaces.com/fitdrift/food-photos/u1-test.jpg');
		expect(req.headers['x-amz-date']).toBe('20270101T120000Z');
		expect(req.headers.Authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIAEXAMPLE\/20270101\/fra1\/s3\/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/);
	});

	it('zwraca zdjęcie właścicielowi, a blokuje innego użytkownika i brak photo_key', async () => {
		const key = 'fitdrift/food-photos/u1-upload-2027-01-01-aaa.jpg';
		const withPhoto = insertFoodLog(uid1, { name: 'Sałatka', meal: null, quantity: 200, units: 'g', calories: 250, protein: 10, fat: 8, carbs: 30, meta: { source: 'photo', photo_key: key } });
		const withoutPhoto = insertFoodLog(uid1, { name: 'Kawa', meal: null, quantity: 200, units: 'ml', calories: 10, protein: 0, fat: 0, carbs: 2 });

		const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
		const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(bytes, { status: 200, headers: { 'Content-Type': 'image/jpeg' } }));

		// cudzy użytkownik -> 404, bez uderzania w S3
		const foreign = await GET({ params: { id: String(withPhoto.id) }, locals: { user: { id: uid2 } } } as never);
		expect(foreign.status).toBe(404);
		expect(fetchSpy).not.toHaveBeenCalled();

		// wpis bez zdjęcia -> 404
		const noPhoto = await GET({ params: { id: String(withoutPhoto.id) }, locals: { user: { id: uid1 } } } as never);
		expect(noPhoto.status).toBe(404);

		// właściciel -> 200 z prywatnym cache
		const own = await GET({ params: { id: String(withPhoto.id) }, locals: { user: { id: uid1 } } } as never);
		expect(own.status).toBe(200);
		expect(own.headers.get('content-type')).toBe('image/jpeg');
		expect(own.headers.get('cache-control')).toBe('private, max-age=86400');
		expect(own.headers.get('x-content-type-options')).toBe('nosniff');
		expect(new Uint8Array(await own.arrayBuffer())).toEqual(bytes);
	});
});
