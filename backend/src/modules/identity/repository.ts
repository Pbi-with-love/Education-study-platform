import { transactional, type Database } from '../../platform/db.ts';
import type { Pool } from 'pg';
import type { CurrentUser as AuthRow } from '../../platform/currentUser.ts';
type Profile = {
  username: string;
  display_name: string;
  bio: string | null;
  headline: string | null;
  avatar_url: string | null;
  level: number;
  reputation_score: string;
};

export async function sameZone(tx: Database, userId: string, zone: string) {
  return !!(await tx.query('SELECT 1 FROM user_profiles WHERE user_id=$1 AND timezone=$2', [userId, zone])).rowCount;
}
export async function zoneKnown(tx: Database, zone: string) {
  return !!(await tx.query('SELECT 1 FROM pg_timezone_names WHERE name=$1', [zone])).rowCount;
}
export function changeZone(tx: Database, userId: string, zone: string) {
  return tx.query('UPDATE user_profiles SET timezone=$2 WHERE user_id=$1 AND timezone IS DISTINCT FROM $2', [userId, zone]);
}

function methods(db: Database) {
  return {
    onboarding(userId: string) {
      return db.query<{ done: boolean; topic_ids: string[]; study_level: 'beginner' | 'intermediate' | 'advanced' | null;
        study_goal: string | null; timezone: string | null }>(
        `SELECT u.onboarding_stage='completed' AS done,p.topic_ids,p.study_level,p.study_goal,p.timezone
         FROM users u JOIN user_profiles p ON p.user_id=u.id WHERE u.id=$1`, [userId]);
    },
    complete(userId: string) {
      return db.query("UPDATE users SET onboarding_stage='completed' WHERE id=$1", [userId]);
    },
    answers(userId: string, ids: string[], level: string, goal: string | null) {
      return db.query('UPDATE user_profiles SET topic_ids=$2,study_level=$3,study_goal=$4 WHERE user_id=$1',
        [userId,ids,level,goal]);
    },
    profile(userId: string) {
      return db.query<Profile & { id: string; email: string }>(
        `SELECT u.id, u.email,
            up.username, up.display_name, up.avatar_url, up.bio, up.headline,
            up.level, up.reputation_score
     FROM users u
     LEFT JOIN user_profiles up ON up.user_id = u.id
     WHERE u.id = $1 LIMIT 1`,
        [userId],
      );
    },
    update(
      displayName: string | null,
      bio: string | null,
      headline: string | null,
      username: string | null,
      userId: string,
    ) {
      return db.query<Profile & { user_id: string }>(
        `UPDATE user_profiles
         SET display_name = COALESCE($1, display_name),
             bio = COALESCE($2, bio),
             headline = COALESCE($3, headline),
             username = COALESCE($4, username),
             updated_at = CURRENT_TIMESTAMP
         WHERE user_id = $5
         RETURNING user_id, username, display_name, bio, headline, avatar_url, level, reputation_score`,
        [displayName, bio, headline, username, userId],
      );
    },
    profiles(ids: string[]) {
      return db.query<Pick<Profile, 'username' | 'display_name' | 'avatar_url' | 'headline' | 'level'> & { user_id: string }>(
        'SELECT user_id,username,display_name,avatar_url,headline,level FROM user_profiles WHERE user_id=ANY($1)',
        [ids],
      );
    },
    timeZone(userId: string) {
      return db.query<{ timezone: string | null }>(
        'SELECT up.timezone FROM users u LEFT JOIN user_profiles up ON up.user_id=u.id WHERE u.id=$1', [userId],
      );
    },
    userIds() {
      return db.query<{ id: string }>('SELECT id FROM users');
    },
    byEmail(email: string) {
      return db.query<AuthRow & { password_hash: string | null }>(
        `
      SELECT
        u.id,
        u.email,
        u.password_hash,
        up.username,
        up.display_name,
        up.avatar_url,
        up.headline,
        up.level
      FROM users u
      LEFT JOIN user_profiles up ON up.user_id = u.id
      WHERE u.email = $1
      LIMIT 1
    `,
        [email],
      );
    },
    byId(userId: string) {
      return db.query<AuthRow>(
        `
      SELECT
        u.id,
        u.email,
        up.username,
        up.display_name,
        up.avatar_url,
        up.headline,
        up.level
      FROM users u
      LEFT JOIN user_profiles up ON up.user_id = u.id
      WHERE u.id = $1
      LIMIT 1
    `,
        [userId],
      );
    },
    existingEmail(email: string) {
      return db.query<{ id: string }>('SELECT id FROM users WHERE email = $1 LIMIT 1', [email]);
    },
    existingUsername(username: string) {
      return db.query<{ user_id: string }>(
        'SELECT user_id FROM user_profiles WHERE username = $1 LIMIT 1',
        [username],
      );
    },
    insertUser(email: string, passwordHash: string) {
      return db.query<{ id: string; email: string }>(
        `
        INSERT INTO users (email, password_hash)
        VALUES ($1, $2)
        RETURNING id, email
      `,
        [email, passwordHash],
      );
    },
    insertProfile(
      userId: string,
      username: string,
      displayName: string,
      headline: string,
      avatarUrl: string,
    ) {
      return db.query<Omit<AuthRow, 'id' | 'email'>>(
        `
        INSERT INTO user_profiles (
          user_id,
          username,
          display_name,
          headline,
          avatar_url
        )
        VALUES ($1, $2, $3, $4, $5)
        RETURNING username, display_name, headline, avatar_url, level
      `,
        [userId, username, displayName, headline, avatarUrl],
      );
    },
    insertSettings(userId: string) {
      return db.query<Record<string, never>>(
        `
        INSERT INTO user_settings (user_id)
        VALUES ($1)
        ON CONFLICT (user_id) DO NOTHING
      `,
        [userId],
      );
    },
    touch(userId: string) {
      return db.query<Record<string, never>>(
        'UPDATE users SET last_seen_at = CURRENT_TIMESTAMP WHERE id = $1',
        [userId],
      );
    },
    activeUser(userId: string) {
      return db.query<AuthRow>(
        `
        SELECT
          u.id,
          u.email,
          up.username,
          up.display_name,
          up.avatar_url,
          up.headline,
          up.level
        FROM users u
        LEFT JOIN user_profiles up ON up.user_id = u.id
        WHERE u.id = $1 AND u.status = 'active'
        LIMIT 1
      `,
        [userId],
      );
    },
  };
}
export function createAuthRepository(pool: Pool) {
  return transactional(pool, methods);
}
export type AuthRepository = ReturnType<typeof createAuthRepository>;
