declare module 'cloudflare:workers' {
	/** Bindings from wrangler.jsonc. */
	export const env: { DB: import('@pyqs/core/db/types').Database };
}
