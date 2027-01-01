import { publicOrigin } from '../../lib/server/auth';
import { getSettings, goalSuggestions, localDate, weightSeries } from '../../lib/server/db';
import { googleFitStatus } from '../../lib/server/googleFit';
import { listPreferences } from '../../lib/server/preferences';
import { listTokens } from '../../lib/server/tokens';

export function load({ locals, url, request }) {
	const uid = locals.user!.id;
	const settings = getSettings(uid);
	const lastWeight = weightSeries(uid).at(-1)?.weight ?? null;
	return {
		settings,
		suggestions: goalSuggestions(settings, lastWeight, localDate()),
		preferences: listPreferences(uid),
		tokens: listTokens(uid),
		googleFit: googleFitStatus(uid),
		mcpUrl: `${publicOrigin(url, request.headers)}/mcp`
	};
}
