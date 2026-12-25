import { defineConfig } from 'vitest/config';

// Osobno od vite.config.ts: testy liczą po stronie serwera, bez wtyczki SvelteKit.
export default defineConfig({
	test: {
		include: ['src/**/*.test.ts'],
		environment: 'node',
		// db() otwiera tę ścieżkę przy pierwszym użyciu — testy nigdy nie dotykają pliku z danymi
		env: { FITDRIFT_DB: ':memory:' }
	}
});
