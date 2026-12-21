import { transactional, type Database } from '../db.ts';
import type { Pool } from 'pg';
export interface AuthRow {
  id: string;
  email: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  headline: string | null;
  level: number;
}
function methods(db: Database) {
  return {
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
      return db.query<{ user_id: string }>('SELECT user_id FROM user_profiles WHERE username = $1 LIMIT 1', [
        username,
      ]);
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
