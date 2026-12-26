const KEY = 'pyqs-shortcuts';

function saved(): boolean {
	try {
		return localStorage.getItem(KEY) !== 'off';
	} catch {
		return true;
	}
}

/** Whether single letters decide papers. People who use speech or a screen reader may need this off. */
class Shortcuts {
	#on = $state(saved());

	get on() {
		return this.#on;
	}

	set on(value: boolean) {
		this.#on = value;
		try {
			localStorage.setItem(KEY, value ? 'on' : 'off');
		} catch {
			// Storage can be turned off. The choice then lasts until the next reload.
		}
	}
}

export const shortcuts = new Shortcuts();
