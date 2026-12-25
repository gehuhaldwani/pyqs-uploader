/** The part of D1's API the queries use, so tests can run them on bun:sqlite. */
export interface Statement {
	bind(...values: unknown[]): Statement;
	all<T>(): Promise<{ results: T[] }>;
	first<T>(): Promise<T | null>;
	run(): Promise<{ meta: { changes: number } }>;
}

export interface Database {
	prepare(sql: string): Statement;
	/** Runs every statement in one transaction. */
	batch(statements: Statement[]): Promise<{ meta: { changes: number } }[]>;
}

export const nowSeconds = () => Math.floor(Date.now() / 1000);

export const isUniqueError = (error: unknown) => error instanceof Error && /UNIQUE constraint failed/i.test(error.message);

/** A request that can't be carried out, with the HTTP status and a message for the person. */
export class RequestError extends Error {
	constructor(
		readonly status: 400 | 401 | 403 | 404 | 409 | 410 | 413 | 429 | 503,
		message: string
	) {
		super(message);
		this.name = 'RequestError';
	}
}

export type SubmissionStatus = 'awaiting_file' | 'pending' | 'decided' | 'published' | 'rejected';
export type Source = 'upload' | 'github_pr' | 'drive';
export type Action = 'add' | 'replace' | 'use_details' | 'reject';
export type DecisionStatus = 'ready' | 'publishing' | 'done' | 'failed' | 'undone';

export const REJECT_REASONS = {
	have_it: 'We already have it',
	unreadable: 'Unreadable',
	wrong_paper: 'Wrong paper',
	not_a_paper: 'Not a question paper',
	other: 'Other'
} as const;
export type RejectReason = keyof typeof REJECT_REASONS;
