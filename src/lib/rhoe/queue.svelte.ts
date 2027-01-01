import { invalidateAll } from '$app/navigation';
import { ApiError, call, newKey } from './api';
import type { Media } from './capture';
import { dropOutgoing, listOutgoing, putOutgoing, type Outgoing } from './outbox';

export interface ServerPending {
	id: number;
	status: 'queued' | 'processing' | 'done' | 'error';
	log_id: number | null;
	error: string | null;
	text: string;
	date: string;
	eaten_time: string | null;
	client_key: string | null;
	mime: string | null;
	updated_at: string;
}
export interface Toast {
	text: string;
	bad?: boolean;
	undo?: () => void | Promise<void>;
}

/** Stan wspólny dla widoków: co czeka w telefonie, co liczy serwer, krótki komunikat i ostatnio dodany posiłek. */
class Queue {
	outgoing = $state<Outgoing[]>([]);
	server = $state<ServerPending[]>([]);
	sending = $state(false);
	toast = $state<Toast | null>(null);
	/** jak długo widać obecny komunikat, w ms */
	toastFor = $state(0);
	/** rośnie, gdy w dzienniku przybył posiłek — tarcza wtedy rozbłyska */
	absorbed = $state(0);
	open = $derived(this.server.filter((p) => p.status !== 'done'));

	#user = 0;
	#timer: ReturnType<typeof setTimeout> | undefined;
	#toastTimer: ReturnType<typeof setTimeout> | undefined;
	#fails = 0;
	#memory: Outgoing[] = [];

	start(user: number): () => void {
		this.#user = user;
		const wake = () => {
			if (!document.hidden) void this.sync();
		};
		window.addEventListener('online', wake);
		document.addEventListener('visibilitychange', wake);
		void this.sync();
		return () => {
			window.removeEventListener('online', wake);
			document.removeEventListener('visibilitychange', wake);
			clearTimeout(this.#timer);
		};
	}

	say(toast: Toast) {
		clearTimeout(this.#toastTimer);
		this.toast = toast;
		this.toastFor = toast.undo ? 8000 : 4000;
		this.#toastTimer = setTimeout(() => (this.toast = null), this.toastFor);
	}

	/** Zwraca false, gdy telefon nie pozwolił zapisać lokalnie (tryb prywatny, brak miejsca). */
	async add(m: { text: string; image: Media | null; date: string; time: string | null }): Promise<boolean> {
		const item: Outgoing = { ...m, key: newKey(), user: this.#user, created: Date.now() };
		let kept = true;
		try {
			await putOutgoing(item);
		} catch {
			this.#memory.push(item);
			kept = false;
		}
		await this.#reload();
		void this.sync();
		return kept;
	}

	async discard(key: string) {
		this.#memory = this.#memory.filter((m) => m.key !== key);
		await dropOutgoing(key).catch(() => {});
		await this.#reload();
	}

	async retry(item: Outgoing) {
		const { error: _e, ...clean } = $state.snapshot(item) as Outgoing;
		if (!this.#memory.some((m) => m.key === item.key)) await putOutgoing(clean);
		await this.sync();
	}

	async #reload() {
		const stored = await listOutgoing(this.#user).catch(() => [] as Outgoing[]);
		this.outgoing = [...stored, ...this.#memory];
	}

	async sync(): Promise<void> {
		clearTimeout(this.#timer);
		if (this.sending) return;
		this.sending = true;
		let offline = false;
		try {
			await this.#reload();
			for (const m of this.outgoing.filter((x) => !x.error)) {
				try {
					const { key, text, image, date, time } = $state.snapshot(m) as Outgoing;
					await call('/api/food/estimate', 'POST', { text, image, date, time, auto_accept: true }, { key, retry: false, timeout: 60_000 });
					this.#memory = this.#memory.filter((x) => x.key !== key);
					await dropOutgoing(key).catch(() => {});
				} catch (err) {
					const e = err as ApiError;
					if (e.status === 400 || e.status === 413 || e.status === 422) {
						const failed = { ...($state.snapshot(m) as Outgoing), error: e.message };
						const inMemory = this.#memory.findIndex((x) => x.key === m.key);
						if (inMemory >= 0) this.#memory[inMemory] = failed;
						else await putOutgoing(failed);
						continue;
					}
					// brak sieci, 401, limit, awaria: zostaje w telefonie i spróbuje później
					offline = true;
					break;
				}
			}
			await this.#reload();
			offline = !(await this.#refresh()) || offline;
		} finally {
			this.sending = false;
		}
		this.#fails = offline ? this.#fails + 1 : 0;
		const waiting = this.outgoing.some((m) => !m.error);
		const busy = this.server.some((p) => p.status === 'queued' || p.status === 'processing');
		if (waiting || busy || offline) this.#timer = setTimeout(() => void this.sync(), offline ? Math.min(60_000, 3000 * 2 ** this.#fails) : 2500);
	}

	async #refresh(): Promise<boolean> {
		try {
			const before = this.server;
			const { pending } = await call<{ pending: ServerPending[] }>('/api/food/pending', 'GET', undefined, { retry: false });
			this.server = pending;
			const fresh = pending.filter((p) => p.status === 'done' && before.some((b) => b.id === p.id && b.status !== 'done'));
			if (fresh.length) {
				await invalidateAll();
				this.absorbed += fresh.length;
			}
			return true;
		} catch {
			return false;
		}
	}

	async cancelServer(id: number) {
		await call(`/api/food/pending?id=${id}`, 'DELETE').catch(() => {});
		await this.sync();
	}

	async retryServer(id: number, text?: string) {
		await call('/api/food/pending', 'POST', { id, text });
		await this.sync();
	}
}
export const queue = new Queue();
