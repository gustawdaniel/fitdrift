import { env } from './env';
import { log } from './log';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Wiadomość do właściciela instancji przez bota Telegrama (TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID).
 * Bez tych zmiennych nic nie robi. Nie rzuca i nie blokuje wywołującego — błąd ląduje w logu.
 */
export function notifyOwner(html: string): void {
	const tokenValue = env.TELEGRAM_BOT_TOKEN;
	const chat = env.TELEGRAM_CHAT_ID;
	if (!tokenValue || !chat) return;
	fetch(`https://api.telegram.org/bot${tokenValue}/sendMessage`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ chat_id: chat, text: html, parse_mode: 'HTML', disable_web_page_preview: true }),
		signal: AbortSignal.timeout(10_000)
	})
		.then(async (res) => {
			if (!res.ok) log('warn', 'telegram_failed', { source: 'notify', status: res.status, detail: (await res.text()).slice(0, 300) });
		})
		.catch((err) => log('warn', 'telegram_failed', { source: 'notify', error: err instanceof Error ? err.message : String(err) }));
}

export interface NtfyMessage {
	/** Tytuł powiadomienia (ASCII — nagłówek HTTP). */
	title: string;
	message: string;
	priority?: 'min' | 'low' | 'default' | 'high' | 'urgent';
	tags?: string;
	click?: string;
}

/**
 * Powiadomienie push przez ntfy (NTFY_URL = pełny adres z tematem, opcjonalnie NTFY_TOKEN).
 * Bez NTFY_URL nic nie robi. Nie rzuca i nie blokuje wywołującego.
 */
export function notifyNtfy(n: NtfyMessage): void {
	const url = env.NTFY_URL?.trim();
	if (!url) return;
	const headers: Record<string, string> = {
		Title: n.title.replace(/[^\x20-\x7E]/g, '?'),
		Priority: n.priority ?? 'default'
	};
	if (n.tags) headers.Tags = n.tags;
	if (n.click) headers.Click = n.click;
	const tok = env.NTFY_TOKEN?.trim();
	if (tok) headers.Authorization = /^(Bearer|Basic)\s+/i.test(tok) ? tok : `Bearer ${tok}`;

	fetch(url, {
		method: 'POST',
		headers,
		body: n.message,
		signal: AbortSignal.timeout(10_000)
	})
		.then(async (res) => {
			if (!res.ok) log('warn', 'ntfy_failed', { source: 'notify', status: res.status, detail: (await res.text()).slice(0, 300) });
		})
		.catch((err) => log('warn', 'ntfy_failed', { source: 'notify', error: err instanceof Error ? err.message : String(err) }));
}

export function notifyNewUser(user: { id: number; email: string; name: string | null }, totalUsers: number): void {
	const label = user.name ?? '(bez nazwy)';
	notifyOwner(
		`🆕 <b>FitDrift: nowe konto</b>\n${esc(label)} — ${esc(user.email)}\n#${user.id} · kont łącznie: ${totalUsers}`
	);
	notifyNtfy({
		title: 'FitDrift: nowe konto',
		message: `${label} — ${user.email}\n#${user.id} · kont łącznie: ${totalUsers}`,
		tags: 'bust_in_silhouette,new',
		click: env.ORIGIN?.startsWith('http') ? env.ORIGIN : undefined
	});
}

export function notifyGlobalQuotaHit(limit: number): void {
	notifyOwner(`⚠️ <b>FitDrift: dzienny limit globalny AI (${limit})</b>\nKonta publiczne wyczerpały dzisiejszą pulę analiz.`);
	notifyNtfy({
		title: `FitDrift: limit globalny AI (${limit})`,
		message: `Konta publiczne wyczerpały dzisiejszą pulę ${limit} analiz AI. Konta z UNLIMITED_EMAILS działają dalej bez ograniczeń.`,
		priority: 'high',
		tags: 'warning,shield',
		click: env.ORIGIN?.startsWith('http') ? `${env.ORIGIN.replace(/\/$/, '')}/errors` : undefined
	});
}
