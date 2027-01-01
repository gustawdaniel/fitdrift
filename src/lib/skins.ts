import type { Component, Snippet } from 'svelte';

export interface SkinShellProps {
	user: number;
	lang: 'pl' | 'en';
	children: Snippet;
}

export interface Skin {
	loadShell: () => Promise<Component<SkinShellProps>>;
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	loadToday: () => Promise<Component<{ data: any }>>;
}

/**
 * Rejestr skórek z własnym układem, ładowanych dynamicznie tylko dla aktywnego motywu.
 * Motywy czysto kolorystyczne (default, pink) nie mają tu wpisu i nie pobierają kodu innych skórek.
 */
export const SKINS: Partial<Record<string, Skin>> = {
	rhoe: {
		loadShell: () => import('./rhoe/Shell.svelte').then((m) => m.default),
		loadToday: () => import('./rhoe/Today.svelte').then((m) => m.default)
	}
};
