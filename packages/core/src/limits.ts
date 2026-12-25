/** Every number that protects the inbox, in one place. */

/** Largest PDF the site and GitHub handle well. */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
/** High, because many students share the campus IP address. */
export const MAX_UPLOADS_PER_NETWORK_HOUR = 30;
export const MAX_UPLOADS_PER_DAY = 300;
/** Tigris gives 5 GB free. The rest is headroom for files waiting to be cleaned up. */
export const MAX_INBOX_BYTES = 4 * 1024 ** 3;

export const TICKET_SECONDS = 10 * 60;
export const CLAIM_SECONDS = 10 * 60;
export const SESSION_SECONDS = 7 * 24 * 60 * 60;
export const REJECTED_FILE_SECONDS = 30 * 24 * 60 * 60;
export const ABANDONED_UPLOAD_SECONDS = 60 * 60;
export const NETWORK_HASH_SECONDS = 24 * 60 * 60;
/** A job that hasn't run for this long shows a warning. */
export const STALE_JOB_SECONDS = 3 * 24 * 60 * 60;
