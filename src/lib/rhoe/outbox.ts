import type { Media } from './capture';

/**
 * Posiłki czekające w telefonie na wysłanie. Zapis w IndexedDB jest pierwszy, wysyłka druga,
 * więc zdjęcie przetrwa brak zasięgu i zamknięcie strony. Serwer rozpoznaje powtórkę po `key`.
 */
export interface Outgoing {
	key: string;
	user: number;
	text: string;
	image: Media | null;
	date: string;
	time: string | null;
	created: number;
	/** serwer odrzucił na stałe (np. zły plik); czeka na decyzję użytkownika */
	error?: string;
}

const open = () =>
	new Promise<IDBDatabase>((resolve, reject) => {
		const r = indexedDB.open('fitdrift-outbox', 1);
		r.onupgradeneeded = () => r.result.createObjectStore('meals', { keyPath: 'key' });
		r.onsuccess = () => resolve(r.result);
		r.onerror = () => reject(r.error);
	});

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
	const d = await open();
	try {
		return await new Promise<T>((resolve, reject) => {
			const t = d.transaction('meals', mode);
			const r = run(t.objectStore('meals'));
			t.oncomplete = () => resolve(r.result);
			t.onerror = t.onabort = () => reject(t.error);
		});
	} finally {
		d.close();
	}
}

export const putOutgoing = (m: Outgoing) => tx('readwrite', (s) => s.put(m));
export const dropOutgoing = (key: string) => tx('readwrite', (s) => s.delete(key));
export const listOutgoing = async (user: number) =>
	((await tx('readonly', (s) => s.getAll())) as Outgoing[]).filter((m) => m.user === user).sort((a, b) => a.created - b.created);
