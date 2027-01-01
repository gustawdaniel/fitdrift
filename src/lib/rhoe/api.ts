/** Wywołania API z ponawianiem. Każdy zapis ma klucz, więc ponowienie po zgubionej odpowiedzi nic nie dubluje. */
export class ApiError extends Error {
	constructor(
		message: string,
		readonly status: number,
		readonly code: string | null,
		readonly data: Record<string, unknown> = {}
	) {
		super(message);
	}
}

export const newKey = () =>
	typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

const WAITS = [600, 2000];

export async function call<T>(path: string, method: 'GET' | 'POST' | 'PATCH' | 'DELETE' = 'GET', body?: unknown, opts: { key?: string; retry?: boolean; timeout?: number } = {}): Promise<T> {
	const key = method === 'GET' ? undefined : (opts.key ?? newKey());
	for (let i = 0; ; i++) {
		let failure: ApiError;
		try {
			const res = await fetch(path, {
				method,
				headers: { ...(method === 'GET' ? {} : { 'Content-Type': 'application/json' }), ...(key ? { 'Idempotency-Key': key } : {}) },
				body: body === undefined ? undefined : JSON.stringify(body),
				signal: AbortSignal.timeout(opts.timeout ?? 20_000)
			});
			const text = await res.text();
			let data: Record<string, unknown> | null = null;
			try {
				data = text ? JSON.parse(text) : {};
			} catch {
				// strona błędu proxy zamiast JSON-a
			}
			if (res.ok && data) return data as T;
			failure = new ApiError(String(data?.error ?? `HTTP ${res.status}`), res.ok ? 502 : res.status, (data?.code as string) ?? null, data ?? {});
		} catch {
			failure = new ApiError('offline', 0, 'offline');
		}
		const passing = failure.status === 0 || (failure.status >= 502 && failure.status <= 504 && failure.code == null);
		if (!passing || opts.retry === false || i >= WAITS.length) throw failure;
		await new Promise((r) => setTimeout(r, WAITS[i]));
	}
}
