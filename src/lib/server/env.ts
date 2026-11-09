import { existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// .env aplikacji ładowany raz, przy pierwszym imporcie (w produkcji zmienne mogą już być w środowisku)
const here = dirname(fileURLToPath(import.meta.url));
const envPath = resolve(here, '../../../.env');
if (existsSync(envPath)) {
	try {
		process.loadEnvFile(envPath);
	} catch {
		// zmienne mogą już być w środowisku
	}
}

export const env = process.env;
