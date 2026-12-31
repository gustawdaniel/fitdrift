import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aiQuota, QuotaError, refundAiQuota, takeAiQuota } from './aiQuota';
import { db, deleteUserData } from './db';
import { notifyNewUser } from './notify';
import { isUserPhotoKey, S3_PHOTO_PREFIX } from './s3';

function insertUser(sub: string, email: string): number {
	const info = db()
		.prepare('INSERT INTO users (google_sub, email, name, created_at) VALUES (?, ?, ?, ?)')
		.run(sub, email, 'Test User', new Date().toISOString());
	return Number(info.lastInsertRowid);
}

const origEnv = { ...process.env };

beforeEach(() => {
	expect(process.env.FITDRIFT_DB).toBe(':memory:');
	const d = db();
	d.exec('DELETE FROM users');
	d.exec('DELETE FROM ai_usage');
	d.exec('DELETE FROM ai_subject_usage');
	process.env.AI_DAILY_LIMIT = '2';
	process.env.AI_GLOBAL_DAILY_LIMIT = '3';
	process.env.OWNER_EMAIL = 'owner@example.com';
	process.env.UNLIMITED_EMAILS = 'vip@example.com';
	delete process.env.NTFY_URL;
	delete process.env.NTFY_TOKEN;
	delete process.env.TELEGRAM_BOT_TOKEN;
	delete process.env.TELEGRAM_CHAT_ID;
});

afterEach(() => {
	vi.restoreAllMocks();
	for (const k of ['AI_DAILY_LIMIT', 'AI_GLOBAL_DAILY_LIMIT', 'OWNER_EMAIL', 'UNLIMITED_EMAILS', 'NTFY_URL', 'NTFY_TOKEN', 'ORIGIN']) {
		if (origEnv[k] === undefined) delete process.env[k];
		else process.env[k] = origEnv[k];
	}
});

describe('aiQuota anti-abuse', () => {
	it('nie resetuje dziennego limitu po usunięciu i ponownym założeniu konta', () => {
		const uid1 = insertUser('sub-attacker', 'attacker@example.com');
		takeAiQuota(uid1);
		takeAiQuota(uid1);
		expect(() => takeAiQuota(uid1)).toThrow(QuotaError);

		deleteUserData(uid1);

		const uid2 = insertUser('sub-attacker', 'attacker@example.com');
		expect(uid2).not.toBe(uid1);
		expect(aiQuota(uid2).used).toBe(2);
		expect(() => takeAiQuota(uid2)).toThrow(QuotaError);
	});

	it('zwraca punkt z obu liczników przy refundAiQuota', () => {
		const uid = insertUser('sub-refund', 'u@example.com');
		takeAiQuota(uid);
		takeAiQuota(uid);
		refundAiQuota(uid);
		expect(aiQuota(uid).used).toBe(1);
		takeAiQuota(uid);
		expect(aiQuota(uid).used).toBe(2);
	});

	it('chroni globalny limit kont publicznych, ale nie blokuje właściciela ani UNLIMITED_EMAILS', () => {
		const u1 = insertUser('sub-1', 'u1@example.com');
		const u2 = insertUser('sub-2', 'u2@example.com');
		const owner = insertUser('sub-owner', 'owner@example.com');
		const vip = insertUser('sub-vip', 'vip@example.com');

		takeAiQuota(u1);
		takeAiQuota(u1);
		takeAiQuota(u2);
		// osiągnięto globalny limit 3 dla kont publicznych
		expect(() => takeAiQuota(u2)).toThrow(QuotaError);

		// właściciel i VIP nadal działają bez limitu
		expect(() => takeAiQuota(owner)).not.toThrow();
		expect(() => takeAiQuota(vip)).not.toThrow();
	});
});

describe('isUserPhotoKey', () => {
	it('akceptuje tylko klucze należące do użytkownika i odrzuca traversal/cudze klucze', () => {
		expect(isUserPhotoKey(`${S3_PHOTO_PREFIX}/u7-upload-2026-12-31-abc.jpg`, 7)).toBe(true);
		expect(isUserPhotoKey(`${S3_PHOTO_PREFIX}/u7-upload-2026-12-31-abc.jpg`, 8)).toBe(false);
		expect(isUserPhotoKey(`${S3_PHOTO_PREFIX}/u70-upload-2026-12-31-abc.jpg`, 7)).toBe(false);
		expect(isUserPhotoKey(`${S3_PHOTO_PREFIX}/upload-2026-12-31-legacy.jpg`, 7)).toBe(false);
		expect(isUserPhotoKey(`${S3_PHOTO_PREFIX}/u7-../secret.jpg`, 7)).toBe(false);
	});
});

describe('notifyNewUser przez ntfy', () => {
	it('wysyła powiadomienie POST na NTFY_URL z Bearer tokenem', () => {
		process.env.NTFY_URL = 'https://ntfy.example.com/fitdrift-signups';
		process.env.NTFY_TOKEN = 'tk_secret123';
		process.env.ORIGIN = 'https://fit.gustawdaniel.com';

		const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('ok', { status: 200 }));
		notifyNewUser({ id: 4, email: 'nowy@example.com', name: 'Jan Kowalski' }, 4);

		expect(fetchMock).toHaveBeenCalledTimes(1);
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe('https://ntfy.example.com/fitdrift-signups');
		expect(init?.method).toBe('POST');
		const headers = init?.headers as Record<string, string>;
		expect(headers.Authorization).toBe('Bearer tk_secret123');
		expect(headers.Title).toBe('FitDrift: nowe konto');
		expect(headers.Click).toBe('https://fit.gustawdaniel.com');
		expect(String(init?.body)).toContain('nowy@example.com');
		expect(String(init?.body)).toContain('kont łącznie: 4');
	});
});
