import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db, insertFoodLog, localDate } from './db';
import { handleRpc } from './mcp';
import { createToken, listTokens, tokenUser, type TokenScope } from './tokens';

const READ_TOOLS = ['get_day', 'get_fitness_history', 'get_insights', 'get_meal', 'get_summary', 'get_weight_history', 'search_food'];
const BLOCKED: [string, Record<string, unknown>][] = [
	['add_meal', { name: 'Jabłko', calories: 80 }],
	['correct_meal', { id: 1, undo: true }],
	['estimate_meal', { description: '2 jajka' }],
	['update_meal', { id: 1, quantity: 50 }],
	['delete_meal', { id: 1 }],
	['log_weight', { weight_kg: 70 }],
	['set_goals', { kcal_max: 1800 }]
];

let uid: number;

beforeEach(() => {
	expect(process.env.FITDRIFT_DB).toBe(':memory:');
	const d = db();
	for (const t of ['users', 'api_tokens', 'food_logs', 'weights', 'ai_usage', 'settings']) d.exec(`DELETE FROM ${t}`);
	const info = d
		.prepare('INSERT INTO users (google_sub, email, name, created_at) VALUES (?, ?, ?, ?)')
		.run('sub-token', 'token@example.com', 'Test User', new Date().toISOString());
	uid = Number(info.lastInsertRowid);
});

const login = (scope?: TokenScope) => tokenUser(`Bearer ${createToken(uid, 'Test', scope).token}`)!;

async function rpc(user: ReturnType<typeof login>, method: string, params: Record<string, unknown> = {}) {
	const res = (await handleRpc({ jsonrpc: '2.0', id: 1, method, params }, user)) as { result: any };
	return res.result;
}
const toolNames = async (user: ReturnType<typeof login>) => (await rpc(user, 'tools/list')).tools.map((t: { name: string }) => t.name).sort();

describe('zakres tokenu', () => {
	it('domyślnie daje pełny dostęp, a lista pokazuje zakres', () => {
		expect(login().scope).toBe('full');
		expect(login('read').scope).toBe('read');
		expect(listTokens(uid).map((t) => t.scope)).toEqual(['read', 'full']);
	});

	it('token tylko do odczytu widzi wyłącznie narzędzia odczytu', async () => {
		expect(await toolNames(login('read'))).toEqual(READ_TOOLS);
		expect(await toolNames(login('full'))).toEqual([...READ_TOOLS, ...BLOCKED.map(([name]) => name)].sort());
	});

	it('token tylko do odczytu czyta dzień', async () => {
		insertFoodLog(uid, { name: 'Owsianka', meal: null, quantity: 200, units: 'g', calories: 300, protein: 10, fat: 5, carbs: 50 });
		const res = await rpc(login('read'), 'tools/call', { name: 'get_day', arguments: {} });
		expect(res.isError).toBeUndefined();
		expect(res.structuredContent.totals.kcal).toBe(300);
	});

	it.each(BLOCKED)('token tylko do odczytu nie wywoła %s, nawet znając nazwę', async (name, args) => {
		const fetchMock = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('bez sieci'));
		const { id } = insertFoodLog(uid, { name: 'Chleb', meal: null, quantity: 100, units: 'g', calories: 250, protein: 8, fat: 2, carbs: 50 });
		const res = await rpc(login('read'), 'tools/call', { name, arguments: 'id' in args ? { ...args, id } : args });

		expect(res.isError).toBe(true);
		expect(res.content[0].text).toContain('tylko do odczytu');
		expect(fetchMock).not.toHaveBeenCalled();
		fetchMock.mockRestore();
		expect(db().prepare('SELECT id, quantity, deleted FROM food_logs').all()).toEqual([{ id, quantity: 100, deleted: 0 }]);
		expect(db().prepare('SELECT COUNT(*) AS n FROM weights').get()).toEqual({ n: 0 });
		expect(db().prepare('SELECT COUNT(*) AS n FROM ai_usage').get()).toEqual({ n: 0 });
	});

	it('token „goals” czyta i ustawia cele, ale nie zmienia wpisów', async () => {
		const user = login('goals');
		expect(await toolNames(user)).toEqual([...READ_TOOLS, 'set_goals'].sort());
		const res = await rpc(user, 'tools/call', { name: 'set_goals', arguments: { kcal_max: 1810, protein_min_g: 120, carbs_max_g: 190, fat_max_g: 60 } });
		expect(res.structuredContent).toMatchObject({ previous: { kcal_max: 2000, protein_min_g: null, carbs_max_g: null, fat_max_g: null }, goals: { kcal_max: 1810, protein_min_g: 120, carbs_max_g: 190, fat_max_g: 60 } });
		const day = await rpc(user, 'tools/call', { name: 'get_day', arguments: {} });
		expect(day.structuredContent.goals).toMatchObject({ kcal_max: 1810, protein_min_g: 120 });
		for (const [name, args] of BLOCKED.filter(([n]) => n !== 'set_goals')) expect((await rpc(user, 'tools/call', { name, arguments: args })).isError, name).toBe(true);
	});

	it('set_goals zmienia tylko podane pole, a przy błędzie nic', async () => {
		const user = login('goals');
		const set = (args: Record<string, unknown>) => rpc(user, 'tools/call', { name: 'set_goals', arguments: args });
		await set({ protein_min_g: 100 });
		expect((await set({ kcal_max: 1900 })).structuredContent.goals).toMatchObject({ kcal_max: 1900, protein_min_g: 100 });
		for (const bad of [{}, { kcal_max: 300 }, { kcal_max: 1700, protein_min_g: 5 }, { kcal_max: 1700, carbs_max_g: 5 }, { kcal_max: 1700, fat_max_g: 900 }, { kcal_max: '1700' }]) expect((await set(bad)).isError).toBe(true);
		const day = await rpc(user, 'tools/call', { name: 'get_day', arguments: {} });
		expect(day.structuredContent.goals).toMatchObject({ kcal_max: 1900, protein_min_g: 100 });
	});

	it('token z pełnym dostępem nadal zapisuje', async () => {
		const res = await rpc(login('full'), 'tools/call', { name: 'log_weight', arguments: { weight_kg: 70 } });
		expect(res.structuredContent).toMatchObject({ date: localDate(), weight_kg: 70 });
	});
});
