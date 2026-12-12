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

export function notifyNewUser(user: { id: number; email: string; name: string | null }, totalUsers: number): void {
	notifyOwner(
		`🆕 <b>FitDrift: nowe konto</b>\n${esc(user.name ?? '(bez nazwy)')} — ${esc(user.email)}\n#${user.id} · kont łącznie: ${totalUsers}`
	);
}
