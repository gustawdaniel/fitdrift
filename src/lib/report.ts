/** Wysyła błąd z przeglądarki do /api/log (keepalive — działa też przy zamykaniu strony). */
export function reportError(
	msg: string,
	fields: { kind?: string; detail?: string; stack?: string; status?: number; level?: 'warn' | 'error' } = {}
): void {
	try {
		fetch('/api/log', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ msg, route: location.pathname + location.search, ...fields }),
			keepalive: true
		}).catch(() => {});
	} catch {
		// raportowanie nigdy nie może wywrócić aplikacji
	}
}

export function installGlobalErrorReporting(): void {
	window.addEventListener('error', (e) => {
		reportError(e.message || 'window_error', {
			kind: 'window.onerror',
			detail: `${e.filename}:${e.lineno}:${e.colno}`,
			stack: e.error?.stack
		});
	});
	window.addEventListener('unhandledrejection', (e) => {
		const r = e.reason;
		reportError(r instanceof Error ? r.message : String(r), {
			kind: 'unhandledrejection',
			stack: r instanceof Error ? r.stack : undefined
		});
	});
}
