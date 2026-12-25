import { Database as Sqlite } from 'bun:sqlite';
import type { Database, Statement } from './types';

/** D1 refuses statements with more bound values than this. */
const MAX_BOUND = 100;

class SqliteStatement implements Statement {
	constructor(
		readonly db: Sqlite,
		readonly sql: string,
		readonly values: unknown[] = []
	) {}

	bind(...values: unknown[]) {
		if (values.length > MAX_BOUND) throw new Error(`Too many bound values: ${values.length}`);
		if (values.some((v) => v === undefined)) throw new Error('D1 does not accept undefined.');
		return new SqliteStatement(this.db, this.sql, values);
	}

	async all<T>() {
		return { results: this.db.query(this.sql).all(...(this.values as never[])) as T[] };
	}

	async first<T>() {
		return (this.db.query(this.sql).get(...(this.values as never[])) as T | null) ?? null;
	}

	runNow() {
		return { meta: { changes: this.db.query(this.sql).run(...(this.values as never[])).changes } };
	}

	async run() {
		return this.runNow();
	}
}

/** An in-memory stand-in for D1, for tests. Pass the migration files' SQL. */
export function createSqlite(...migrations: string[]): Database & { raw: Sqlite } {
	const raw = new Sqlite(':memory:');
	raw.run('PRAGMA foreign_keys = ON');
	for (const sql of migrations) raw.exec(sql);
	return {
		raw,
		prepare: (sql) => new SqliteStatement(raw, sql),
		batch: async (statements) => raw.transaction(() => statements.map((s) => (s as SqliteStatement).runNow()))()
	};
}
