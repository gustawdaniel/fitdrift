import { SKINS } from '../lib/skins';

export async function load({ data }) {
	const skin = data.user ? SKINS[data.theme] : undefined;
	const shell = skin ? await skin.loadShell() : null;
	return { ...data, shell };
}
