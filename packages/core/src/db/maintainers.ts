import { randomToken, sha256 } from '../crypto';
import { SESSION_SECONDS } from '../limits';
import { type Database, RequestError } from './types';

export interface Maintainer {
	github_id: number;
	login: string;
}

/** Signs in an active maintainer and returns the session token for the cookie, or null for anyone else. */
export async function createSession(db: Database, user: { id: number; login: string }, now: number): Promise<string | null> {
	const known = await db.prepare('UPDATE maintainers SET login = ?2 WHERE github_id = ?1 AND active = 1').bind(user.id, user.login).run();
	if (!known.meta.changes) return null;
	const token = randomToken();
	await db
		.prepare('INSERT INTO sessions (token_hash, github_id, expires_at) VALUES (?, ?, ?)')
		.bind(await sha256(token), user.id, now + SESSION_SECONDS)
		.run();
	return token;
}

export async function getSession(db: Database, token: string, now: number): Promise<Maintainer | null> {
	return db
		.prepare(
			`SELECT m.github_id, m.login FROM sessions AS s JOIN maintainers AS m ON m.github_id = s.github_id
			WHERE s.token_hash = ? AND s.expires_at > ? AND m.active = 1`
		)
		.bind(await sha256(token), now)
		.first<Maintainer>();
}

export async function deleteSession(db: Database, token: string): Promise<void> {
	await db
		.prepare('DELETE FROM sessions WHERE token_hash = ?')
		.bind(await sha256(token))
		.run();
}

export async function listMaintainers(db: Database): Promise<(Maintainer & { active: number })[]> {
	return (await db.prepare('SELECT github_id, login, active FROM maintainers ORDER BY login').all<Maintainer & { active: number }>()).results;
}

export async function addMaintainer(db: Database, user: Maintainer): Promise<void> {
	await db
		.prepare('INSERT INTO maintainers (github_id, login) VALUES (?, ?) ON CONFLICT (github_id) DO UPDATE SET login = excluded.login, active = 1')
		.bind(user.github_id, user.login)
		.run();
}

export async function removeMaintainer(db: Database, githubId: number, by: number): Promise<void> {
	if (githubId === by) throw new RequestError(400, "You can't remove yourself.");
	const [removed] = await db.batch([
		db
			.prepare(
				'UPDATE maintainers SET active = 0 WHERE github_id = ?1 AND active = 1 AND EXISTS (SELECT 1 FROM maintainers WHERE active = 1 AND github_id = ?2)'
			)
			.bind(githubId, by),
		db.prepare('DELETE FROM sessions WHERE github_id = ? AND changes() = 1').bind(githubId)
	]);
	if (!removed.meta.changes) throw new RequestError(409, 'The maintainer list changed. Refresh it and keep at least one active maintainer.');
}
