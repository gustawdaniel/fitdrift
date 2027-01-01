import { readJson } from './http';

/** Pobieranie z Google Fit działające w tle na serwerze. */
export interface FitJob {
	id: string;
	kind: 'sync' | 'history';
	state: 'running' | 'done' | 'failed';
	/** Postęp 0..1, liczony tylko przy pobieraniu historii. */
	progress: number;
	summary: { weights: number; days: number; sessions: number; points: number } | null;
	history: { hours: number; days: number; sessions: number; points: number; failed: number } | null;
	error: string | null;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Czeka na koniec pobierania; pojedyncze błędy sieci po drodze nie przerywają czekania. */
export async function followFitJob(id: string, fallback: string, onProgress?: (share: number) => void, every = 2000): Promise<FitJob> {
	for (let misses = 0; ; ) {
		await wait(every);
		let job: FitJob | null;
		try {
			job = (await readJson<{ status: { job: FitJob | null } }>(await fetch('/api/google-fit'), fallback)).status.job;
			misses = 0;
		} catch (e) {
			if (++misses >= 5) throw e;
			continue;
		}
		// restart serwera kasuje pobieranie z pamięci
		if (job?.id !== id) throw new Error(`${fallback}: pobieranie zostało przerwane, spróbuj ponownie`);
		onProgress?.(job.progress);
		if (job.state === 'failed') throw new Error(job.error ?? fallback);
		if (job.state === 'done') return job;
	}
}

export async function runFitJob(body: { days?: number; history?: boolean }, fallback: string, onProgress?: (share: number) => void): Promise<FitJob> {
	const res = await fetch('/api/google-fit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
	const { job } = await readJson<{ job: FitJob }>(res, fallback);
	return followFitJob(job.id, fallback, onProgress);
}
