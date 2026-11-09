/**
 * Czyta odpowiedź API jako JSON. Przy błędzie rzuca Error z `error` z serwera,
 * a gdy zamiast JSON-a przyjdzie HTML (strona błędu proxy: Cloudflare/Caddy) —
 * czytelny komunikat zamiast "Unexpected token '<'".
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function readJson<T = any>(res: Response, fallback: string): Promise<T> {
	const body = await res.text();
	let data: (T & { error?: string }) | null = null;
	try {
		data = body ? JSON.parse(body) : null;
	} catch {
		throw new Error(
			res.ok
				? `${fallback}: serwer zwrócił nieprawidłową odpowiedź`
				: `${fallback}: serwer chwilowo niedostępny (HTTP ${res.status}), spróbuj ponownie`
		);
	}
	if (!res.ok) throw new Error(data?.error ?? `${fallback} (HTTP ${res.status})`);
	return data as T;
}
