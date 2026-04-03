import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { pool, query } from '../db.js';
import {
  clearRefreshCookie,
  findRefreshSession,
  getRefreshCookieName,
  issueRefreshToken,
  revokeRefreshTokenByJti,
  setRefreshCookie,
  signAccessToken,
  verifyRefreshToken,
} from '../lib/auth.js';

export function sanitizeUser(row) {
  return {
    id: row.id,
    email: row.email,
    username: row.username,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    headline: row.headline,
    level: row.level,
  };
}

async function getUserWithProfileByEmail(email) {
  const result = await query(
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

  return result.rows[0] || null;
}

async function getUserWithProfileById(userId) {
  const result = await query(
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

  return result.rows[0] || null;
}

function makeUsernameSeed(email) {
  const base = email.split('@')[0].toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 20) || 'learner';
  return `${base}_${crypto.randomUUID().slice(0, 6)}`;
}

export async function registerUser(res, { email, password, username, displayName }) {
  if (!email || !password) {
    const err = new Error('Email and password are required.');
    err.status = 400;
    throw err;
  }

  if (String(password).length < 8) {
    const err = new Error('Password must be at least 8 characters.');
    err.status = 400;
    throw err;
  }

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const existingUser = await client.query(
      'SELECT id FROM users WHERE email = $1 LIMIT 1',
      [email],
    );

    if (existingUser.rowCount > 0) {
      await client.query('ROLLBACK');
      const err = new Error('Email is already registered.');
      err.status = 409;
      throw err;
    }

    const safeUsername = (username || makeUsernameSeed(email)).trim().toLowerCase();
    const usernameExists = await client.query(
      'SELECT user_id FROM user_profiles WHERE username = $1 LIMIT 1',
      [safeUsername],
    );

    if (usernameExists.rowCount > 0) {
      await client.query('ROLLBACK');
      const err = new Error('Username is already taken.');
      err.status = 409;
      throw err;
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const userInsert = await client.query(
      `
        INSERT INTO users (email, password_hash)
        VALUES ($1, $2)
        RETURNING id, email
      `,
      [email, passwordHash],
    );

    const user = userInsert.rows[0];

    const profileInsert = await client.query(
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
      [
        user.id,
        safeUsername,
        displayName || safeUsername,
        'Future-ready learner',
        `https://api.dicebear.com/7.x/avataaars/svg?seed=${safeUsername}`,
      ],
    );

    await client.query(
      `
        INSERT INTO user_settings (user_id)
        VALUES ($1)
        ON CONFLICT (user_id) DO NOTHING
      `,
      [user.id],
    );

    await client.query('COMMIT');

    const fullUser = {
      ...user,
      ...profileInsert.rows[0],
    };

    const accessToken = signAccessToken({
      id: fullUser.id,
      email: fullUser.email,
      username: fullUser.username,
    });
    const refreshToken = await issueRefreshToken({
      id: fullUser.id,
      email: fullUser.email,
      username: fullUser.username,
    });

    setRefreshCookie(res, refreshToken);

    return {
      ok: true,
      accessToken,
      user: sanitizeUser(fullUser),
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function loginUser(res, { email, password }) {
  if (!email || !password) {
    const err = new Error('Email and password are required.');
    err.status = 400;
    throw err;
  }

  const user = await getUserWithProfileByEmail(email);

  if (!user?.password_hash) {
    const err = new Error('Invalid credentials.');
    err.status = 401;
    throw err;
  }

  const isValidPassword = await bcrypt.compare(password, user.password_hash);

  if (!isValidPassword) {
    const err = new Error('Invalid credentials.');
    err.status = 401;
    throw err;
  }

  await query(
    'UPDATE users SET last_seen_at = CURRENT_TIMESTAMP WHERE id = $1',
    [user.id],
  );

  const accessToken = signAccessToken({
    id: user.id,
    email: user.email,
    username: user.username,
  });
  const refreshToken = await issueRefreshToken({
    id: user.id,
    email: user.email,
    username: user.username,
  });

  setRefreshCookie(res, refreshToken);

  return {
    ok: true,
    accessToken,
    user: sanitizeUser(user),
  };
}

export async function refreshUserToken(req, res) {
  const refreshToken = req.cookies?.[getRefreshCookieName()];

  if (!refreshToken) {
    const err = new Error('Refresh token is required.');
    err.status = 401;
    throw err;
  }

  const payload = verifyRefreshToken(refreshToken);
  const storedUserId = await findRefreshSession(payload.jti);

  if (!storedUserId || storedUserId !== payload.sub) {
    clearRefreshCookie(res);
    const err = new Error('Refresh session is no longer valid.');
    err.status = 401;
    throw err;
  }

  await revokeRefreshTokenByJti(payload.jti);

  const user = await getUserWithProfileById(payload.sub);

  if (!user) {
    clearRefreshCookie(res);
    const err = new Error('User not found.');
    err.status = 401;
    throw err;
  }

  const accessToken = signAccessToken({
    id: user.id,
    email: user.email,
    username: user.username,
  });
  const nextRefreshToken = await issueRefreshToken({
    id: user.id,
    email: user.email,
    username: user.username,
  });

  setRefreshCookie(res, nextRefreshToken);

  return {
    ok: true,
    accessToken,
    user: sanitizeUser(user),
  };
}

export async function logoutUser(req, res) {
  const refreshToken = req.cookies?.[getRefreshCookieName()];

  if (refreshToken) {
    try {
      const payload = verifyRefreshToken(refreshToken);
      await revokeRefreshTokenByJti(payload.jti);
    } catch (error) {
      // Ignore invalid refresh token during logout.
    }
  }

  clearRefreshCookie(res);

  return { ok: true, message: 'Logged out successfully.' };
}

export async function getMe(user) {
  return { ok: true, user: sanitizeUser(user) };
}

export { clearRefreshCookie };
