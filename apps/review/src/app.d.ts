import type { Maintainer } from '@pyqs/core/db/maintainers';

declare global {
	namespace App {
		interface Locals {
			/** Set on every route except sign-in and the job endpoints. */
			maintainer: Maintainer;
		}
	}
}
