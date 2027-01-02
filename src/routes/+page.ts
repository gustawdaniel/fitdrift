import { SKINS } from '../lib/skins';

export async function load({ data }) {
	const skin = SKINS[data.settings.theme];
	const todayView = skin ? await skin.loadToday() : null;
	return { ...data, todayView };
}
