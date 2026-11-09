import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	server: {
		allowedHosts: true // dev przez Tailscale/LAN — dopuść dowolny Host
	},
	ssr: {
		// ikony Lucide to pliki .svelte — muszą przejść przez kompilator, nie przez require Node
		noExternal: ['@lucide/svelte']
	},
	plugins: [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter()
		})
	]
});
