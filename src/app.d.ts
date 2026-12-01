// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	namespace App {
		// interface Error {}
		// interface Locals {}
		// interface PageData {}
		interface PageState {
			/** Current wizard step (1–5), set with shallow routing. */
			step?: number;
			/** The step this history entry was reached from, so "Back" can use history.back(). */
			from?: number;
		}
		// interface Platform {}
		namespace Superforms {
			/** Status message set with superforms' `message()` in form actions. */
			type Message = { type: 'error' | 'success'; text: string };
		}
	}
}

export {};
