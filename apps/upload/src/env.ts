import { defineEnvVars } from '@sveltejs/kit/env';

const optional = (value: string | undefined) => value || undefined;

// All optional, so the app still starts without them. The server then says that uploads are switched off.
export const variables = defineEnvVars({
	STORAGE_URL: { schema: optional, description: 'Address of the private bucket, such as https://pyqs-inbox.t3.storage.dev' },
	STORAGE_ACCESS_KEY_ID: { schema: optional, description: 'Access key for that bucket' },
	STORAGE_SECRET_ACCESS_KEY: { schema: optional, description: 'Secret for that access key' },
	NETWORK_SECRET: { schema: optional, description: 'Random text used to hash IP addresses' },
	TURNSTILE_SITE_KEY: { schema: optional, description: 'Turnstile site key, sent to the browser' },
	TURNSTILE_SECRET: { schema: optional, description: 'Turnstile secret key' }
});
