import { fileURLToPath } from 'node:url';
import adapter from '@sveltejs/adapter-cloudflare';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

// Both apps share one local database. The path must be absolute: Bun on Windows fails on `..` paths that exist.
const state = fileURLToPath(new URL('../../.local/state/v3', import.meta.url));

export default defineConfig({
	// The shared UI package holds the fonts.
	// The editor is loaded on first use. Without this, the dev server finds its packages only then, and reloads the page.
	optimizeDeps: { entries: ['src/routes/**/*.svelte', 'src/lib/components/editor/*.svelte'] },
	server: { fs: { allow: [fileURLToPath(new URL('../../packages', import.meta.url))] } },
	plugins: [
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				runes: ({ filename }) => (filename.split(/[/\\]/).includes('node_modules') ? undefined : true)
			},
			adapter: adapter({ platformProxy: { persist: { path: state } } })
		})
	]
});
