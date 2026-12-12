#!/usr/bin/env node
/**
 * db-count.mjs — wypisuje wynik zapytania COUNT na bazie (dla Makefile: „czy krok jest już zrobiony?”).
 * Brak bazy lub tabeli = -1 (krok trzeba wykonać).
 * Użycie: node scripts/db-count.mjs "SELECT COUNT(*) FROM basic_foods"
 */
import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DB_PATH = process.env.FITDRIFT_DB ?? join(resolve(__dirname, '..'), 'data', 'fitdrift.db');

let n = -1;
if (existsSync(DB_PATH)) {
	try {
		const db = new DatabaseSync(DB_PATH, { readOnly: true });
		n = Number(Object.values(db.prepare(process.argv[2]).get() ?? {})[0] ?? -1);
	} catch {
		n = -1;
	}
}
console.log(n);
