import type { AdminUsersQuery, SystemRole, StudyLevel } from '@nexus/contracts';
import { transactional, type Database } from '../../../platform/db.ts';
import type { Pool } from 'pg';
import { hallPreferenceQueries } from './hallPreferences.ts';
import type { CurrentUser as AuthRow } from '../../../platform/currentUser.ts';
const suspended = "(u.status='suspended' AND (u.suspended_until IS NULL OR u.suspended_until>clock_timestamp()))";
const suspensionFields = `${suspended} AS suspended, u.suspended_until`;
export type Suspension = { suspended: true; suspended_until: Date | null }
  | { suspended?: false; suspended_until?: Date | null };
type Profile = {
  username: string;
  display_name: string;
  bio: string | null;
  headline: string | null;
  avatar_url: string | null;
  level: number;
  reputation_score: string;
};

export async function zoneKnown(tx: Database, zone: string) {
  return !!(await tx.query('SELECT 1 FROM pg_timezone_names WHERE name=$1', [zone])).rowCount;
}
export function holdUser(tx: Database, userId: string) {
  return tx.query('SELECT 1 FROM users WHERE id=$1 FOR KEY SHARE', [userId]);
}
export function changeZone(tx: Database, userId: string, zone: string) {
  return tx.query('UPDATE user_profiles SET timezone=$2 WHERE user_id=$1 AND timezone IS DISTINCT FROM $2', [userId, zone]);
}

function methods(db: Database) {
  return {
    ...hallPreferenceQueries(db),
    async setSuggested(userId: string, on: boolean) {
      await db.query(`UPDATE user_profiles SET suggest_since=CASE WHEN $2 THEN clock_timestamp() END
        WHERE user_id=$1 AND (suggest_since IS NOT NULL)<>$2`, [userId,on]);
    },
    async matchProfiles(ids: string[], madeAt?: string) {
      // Hold candidate accounts through insertion. Read again after any wait for deletion.
      if (madeAt) await db.query('SELECT id FROM users WHERE id=ANY($1) ORDER BY id FOR KEY SHARE',[ids]);
      // Retain microseconds for comparing stays and list creation against consent.
      const { rows } = await db.query<{userId: string; topicIds: string[]; level: StudyLevel | null;
        timeZone: string | null; suggestSince: string | null}>(`
        SELECT p.user_id AS "userId",p.topic_ids AS "topicIds",p.study_level AS level,
          p.timezone AS "timeZone",p.suggest_since::text AS "suggestSince"
        FROM user_profiles p JOIN users u ON u.id=p.user_id
        WHERE p.user_id=ANY($1) AND NOT ${suspended}
          AND ($2::timestamptz IS NULL OR p.suggest_since<=$2)`, [ids,madeAt]);
      return new Map(rows.map(row => [row.userId,row]));
    },
    async matchCandidates(q: { userId: string; topicIds: string[]; level: StudyLevel | null;
      exclude: string[]; limit: number; date: string }) {
      const { rows } = await db.query<{id: string; tie: string}>(`
        SELECT p.user_id AS id,md5($1::text || p.user_id::text || $6) AS tie
        FROM user_profiles p JOIN users u ON u.id=p.user_id
        WHERE p.topic_ids && $2::uuid[] AND p.suggest_since IS NOT NULL AND p.user_id<>ALL($4::uuid[])
          AND NOT ${suspended}
        ORDER BY (SELECT count(*) FROM unnest(p.topic_ids) t WHERE t=ANY($2))
          + CASE WHEN p.study_level=$3 THEN 1 ELSE 0 END DESC,tie LIMIT $5`,
      [q.userId,q.topicIds,q.level,q.exclude,q.limit,q.date]);
      return rows;
    },
    repeatableRead() {
      // Must be the first statement of the transaction.
      return db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    },
    async exportOwn(userId: string) {
      const one = async (sql: string) => (await db.query(sql, [userId])).rows[0] ?? null;
      return {
        role: (await one('SELECT role FROM users WHERE id=$1'))?.role,
        account: await one('SELECT id,email,created_at AS "createdAt" FROM users WHERE id=$1'),
        profile: await one(`SELECT username,display_name AS "displayName",bio,headline,avatar_url AS "avatarUrl",locale,
          level,reputation_score AS "reputationScore",visibility FROM user_profiles WHERE user_id=$1`),
        settings: await one(`SELECT theme,allow_dm AS "allowDm",allow_room_invites AS "allowRoomInvites",
          focus_mode_auto_mute AS "focusModeAutoMute",notification_preferences AS "notificationPreferences" FROM user_settings WHERE user_id=$1`),
        onboarding: await one(`SELECT u.onboarding_stage='completed' AS done,p.topic_ids AS "topicIds",
          p.study_level AS "studyLevel",p.study_goal AS "studyGoal"
          FROM users u JOIN user_profiles p ON p.user_id=u.id WHERE u.id=$1`),
        timeZone: (await one('SELECT timezone FROM user_profiles WHERE user_id=$1'))?.timezone ?? null,
      };
    },
    passwordHash(userId: string) {
      return db.query<{ password_hash: string | null }>('SELECT password_hash FROM users WHERE id=$1', [userId]);
    },
    // The key of `lockUser` in progress.
    lockUser(userId: string) {
      return db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [userId]);
    },
    async entryAccount(userId: string, lock: boolean) {
      if (lock) await db.query('SELECT id FROM users WHERE id=$1 FOR SHARE',[userId]);
      return (await db.query<Suspension>(`SELECT ${suspensionFields} FROM users u WHERE id=$1`,[userId])).rows[0];
    },
    // Names of accounts that chose to be shown, and are not suspended.
    async publicNames(ids: string[]) {
      return (await db.query<{ user_id: string; display_name: string }>(
        `SELECT p.user_id,p.display_name FROM user_profiles p
         JOIN users u ON u.id=p.user_id JOIN hall_preferences h ON h.user_id=p.user_id
         WHERE p.user_id=ANY($1) AND h.visibility='public' AND NOT ${suspended}`,[ids])).rows;
    },
    async suspendedIds(ids: string[]) {
      return (await db.query<{id:string}>(`SELECT id FROM users u WHERE id=ANY($1) AND ${suspended}`,[ids])).rows;
    },
    keepAccount(userId: string) {
      return db.query('SELECT 1 FROM users WHERE id=$1 FOR KEY SHARE', [userId]);
    },
    // Waits for transactions that are still writing rows which reference the user.
    // 'save' still excludes admission and other saves, but lets a room-lock holder write rows that reference the user.
    lockAccount(userId: string, mode: 'share' | 'save' | 'update' = 'update') {
      const lock = { share: 'SHARE', save: 'NO KEY UPDATE', update: 'UPDATE' }[mode];
      return db.query(`SELECT 1 FROM users WHERE id=$1 FOR ${lock}`, [userId]);
    },
    deleteUser(userId: string) {
      return db.query('DELETE FROM users WHERE id=$1', [userId]);
    },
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
         -- A name equal to the username was never chosen (it may hold the email), so it follows the username,
         -- also when the edit form sends it back.
         SET display_name = CASE WHEN COALESCE($1, display_name) = username THEN COALESCE($4, username)
               ELSE COALESCE($1, display_name) END,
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
    byUsername(username: string) {
      return db.query<{ user_id: string; username: string }>(
        'SELECT user_id,username FROM user_profiles WHERE lower(username)=lower($1)', [username]);
    },
    userIds() {
      return db.query<{ id: string }>('SELECT id FROM users');
    },
    byEmail(email: string) {
      return db.query<AuthRow & Suspension & { password_hash: string | null }>(
        `
      SELECT
        u.id,
        u.email, u.role, ${suspensionFields},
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
      return db.query<AuthRow & Suspension & { timezone?: string | null }>(
        `
      SELECT
        u.id,
        u.email, u.role, ${suspensionFields},
        up.username,
        up.display_name,
        up.avatar_url,
        up.headline,
        up.level,
        up.timezone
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
      return db.query<{ id: string; email: string; role: SystemRole }>(
        `
        INSERT INTO users (email, password_hash)
        VALUES ($1, $2)
        RETURNING id, email, role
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
      return db.query<Omit<AuthRow, 'id' | 'email' | 'role'>>(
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
    notificationPreferences(userIds: string[]) {
      return db.query<{ user_id: string; preferences: Record<string, unknown> }>(
        'SELECT user_id,notification_preferences AS preferences FROM user_settings WHERE user_id=ANY($1)', [userIds]);
    },
    saveNotificationPreferences(userId: string, partial: object) {
      return db.query(
        `INSERT INTO user_settings(user_id,notification_preferences) VALUES($1,$2)
         ON CONFLICT (user_id) DO UPDATE
         SET notification_preferences=user_settings.notification_preferences||excluded.notification_preferences`,
        [userId, JSON.stringify(partial)]);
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
      return db.query<AuthRow & Suspension>(
        `
        SELECT
          u.id,
          u.email, u.role, ${suspensionFields},
          up.username,
          up.display_name,
          up.avatar_url,
          up.headline,
          up.level
        FROM users u
        LEFT JOIN user_profiles up ON up.user_id = u.id
        WHERE u.id = $1 AND u.status IN ('active','suspended')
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

// Separate two-integer advisory namespace from progress's per-user bigint keys.
export function lockAdmins(tx: Database) {
  return tx.query('SELECT pg_advisory_xact_lock(55, 1)');
}

export async function countAdmins(tx: Database) {
  return (await tx.query<{ count: number }>("SELECT count(*)::int FROM users WHERE role='admin'")).rows[0].count;
}

export async function systemRole(userId: string, tx: Database) {
  await tx.query('SELECT id FROM users WHERE id=$1 FOR SHARE',[userId]);
  return (await tx.query<{ role: SystemRole; status: string }>(
    `SELECT role,CASE WHEN u.status='suspended' AND NOT ${suspended} THEN 'active' ELSE status END AS status
     FROM users u WHERE id=$1`,[userId])).rows[0];
}

export async function accountByEmail(email: string, tx: Database) {
  return (await tx.query<{ id: string }>('SELECT id FROM users WHERE email=$1',[email])).rows[0]?.id;
}

export function setSystemRole(userId: string, role: SystemRole, tx: Database) {
  return tx.query(`UPDATE users SET role=$2::varchar,
    status=CASE WHEN $2='admin' THEN 'active' ELSE status END,
    suspended_until=CASE WHEN $2='admin' THEN NULL ELSE suspended_until END WHERE id=$1`,[userId,role]);
}

export async function findUsers(query: AdminUsersQuery | { id: string }, tx: Database) {
  const result = await tx.query<{ userId: string; username: string; displayName: string; avatarUrl: string | null;
    role: SystemRole; createdAt: Date } & Suspension>(
    `SELECT u.id AS "userId",p.username,p.display_name AS "displayName",p.avatar_url AS "avatarUrl",
      ${suspensionFields},u.role,u.created_at AS "createdAt" FROM users u JOIN user_profiles p ON p.user_id=u.id
      WHERE u.id=$1 OR u.role=$2 OR strpos(lower(p.username),lower($3))>0 OR strpos(lower(p.display_name),lower($3))>0
        OR ($4 AND ${suspended})
      ORDER BY p.username LIMIT 50`,['id' in query ? query.id : null,'role' in query ? query.role : null,
    'q' in query ? query.q : null,'suspended' in query]);
  return result.rows.map(({role,createdAt,suspended,suspended_until,...person}) => ({
    role,createdAt:createdAt.toISOString(),person,suspension:suspended ? {until:suspended_until?.toISOString() ?? null} : null,
  }));
}

export async function suspensionTarget(id: string, until: string | null, tx: Database) {
  // Conflicts with entry's FOR SHARE, while unrelated foreign keys can still be checked.
  await tx.query('SELECT id FROM users WHERE id=$1 FOR NO KEY UPDATE',[id]);
  return (await tx.query<{ role: SystemRole; suspended: boolean; same: boolean; valid: boolean }>(
    `SELECT role,${suspended} AS suspended, suspended_until IS NOT DISTINCT FROM $2::timestamptz AS same,
      $2::timestamptz IS NULL OR $2>clock_timestamp() AS valid FROM users u WHERE id=$1`,[id,until])).rows[0];
}

export function setSuspension(id: string, until: string | null, lift: boolean, tx: Database) {
  return tx.query('UPDATE users SET status=$2,suspended_until=$3 WHERE id=$1',[id,lift ? 'active' : 'suspended',until]);
}

export async function accountAge(userId: string, tx: Database) {
  return (await tx.query<{ createdAt: Date; now: Date }>(
    'SELECT created_at AS "createdAt",clock_timestamp() AS now FROM users WHERE id=$1', [userId])).rows[0];
}
