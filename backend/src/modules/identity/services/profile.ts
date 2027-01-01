import type { AuthRepository } from '../repositories/repository.ts';
import type { Database } from '../../../platform/db.ts';
import { AppError } from '../../../platform/appError.ts';
export type PublicProfile = { username: string; displayName: string; avatarUrl: string | null; headline: string | null; level: number };
export function defaultAvatarUrl(seed: string) {
  return `https://api.dicebear.com/7.x/avataaars/svg?seed=${seed}`;
}
// An offset such as +07:00 is read the other way round by Postgres, so only names pass.
export function validTimeZone(zone: string | null) {
  if (!zone?.includes('/')) return 'UTC';
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return zone;
  } catch {
    return 'UTC';
  }
}
export function createProfileService(repo: AuthRepository, renamed?: (userId: string) => Promise<void>) {
  async function publicProfiles(ids: string[], tx?: Database) {
    const profiles = new Map<string, PublicProfile>();
    if (!ids.length) return profiles;
    const result = await (tx ? repo.within(tx) : repo).profiles([...new Set(ids)]);
    for (const row of result.rows)
      profiles.set(row.user_id, {
        username: row.username,
        displayName: row.display_name,
        avatarUrl: row.avatar_url,
        headline: row.headline,
        level: row.level,
      });
    return profiles;
  }
  async function ownProfile(userId: string) {
    const userResult = await repo.profile(userId);

    if (userResult.rowCount === 0) {
      throw new AppError('USER_NOT_FOUND');
    }

    const row = userResult.rows[0];

    return {
      id: row.id,
      email: row.email,
      username: row.username,
      displayName: row.display_name,
      avatarUrl: row.avatar_url || defaultAvatarUrl(row.id),
      bio: row.bio,
      headline: row.headline,
      level: row.level || 1,
      reputationScore: row.reputation_score || 0,
    };
  }
  async function updateUserProfile(
    userId: string,
    {
      displayName,
      bio,
      headline,
      username,
    }: { displayName?: string; bio?: string; headline?: string; username?: string },
  ) {
    const update = (client: Pick<AuthRepository, 'update'>) =>
      client.update(displayName || null, bio || null, headline || null, username || null, userId);

    const before = displayName ? (await publicProfiles([userId])).get(userId)?.displayName : undefined;
    let result;
    try {
      result = username === undefined ? await update(repo) : await repo.transaction(update);
    } catch (error) {
      if (username !== undefined && (error as { code?: string }).code === '23505')
        throw new AppError('USERNAME_TAKEN');
      throw error;
    }
    if (result.rowCount === 0) {
      throw new AppError('USER_NOT_FOUND');
    }

    const row = result.rows[0];
    if (displayName && row.display_name !== before) await renamed?.(userId);
    return {
      ok: true,
      user: {
        userId: row.user_id,
        username: row.username,
        displayName: row.display_name,
        bio: row.bio,
        headline: row.headline,
        avatarUrl: row.avatar_url,
        level: row.level,
        reputationScore: row.reputation_score,
      },
    };
  }

  async function timeZone(userId: string, tx?: Database) {
    const row = (await (tx ? repo.within(tx) : repo).timeZone(userId)).rows[0];
    return row ? validTimeZone(row.timezone) : null;
  }
  // The exact name, else the only one when case is ignored.
  async function findByUsername(username: string, tx?: Database) {
    const { rows } = await (tx ? repo.within(tx) : repo).byUsername(username);
    const found = rows.find((row) => row.username === username) ?? (rows.length === 1 ? rows[0] : undefined);
    return found?.user_id ?? null;
  }
  const userIds = async () => (await repo.userIds()).rows.map((row) => row.id);

  return { publicProfiles, ownProfile, updateUserProfile, timeZone, userIds, findByUsername };
}
