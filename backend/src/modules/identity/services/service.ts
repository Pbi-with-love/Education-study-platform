import { describeError, type Logger } from '../../../platform/logger.ts';
import type { AuthRepository, Suspension } from '../repositories/repository.ts';
import { AppError } from '../../../platform/appError.ts';
import crypto from 'node:crypto';
import { defaultAvatarUrl } from './profile.ts';
import type { Tokens } from '../cache/tokens.ts';
import type { Passwords } from './passwords.ts';
import type { CurrentUser } from '../../../platform/currentUser.ts';
import { saveTimeZone } from './onboarding.ts';
type Credentials = { timeZone?: string; email?: string; password?: string; username?: string; displayName?: string };

export function assertUsable(row: Suspension) {
  if (row.suspended) throw new AppError('SUSPENDED', undefined, 403, row.suspended_until?.toISOString() ?? null);
}

export function createAuthService({
  repo,
  tokens,
  passwords, logger,
}: {
  logger?: Logger;
  repo: AuthRepository;
  tokens: Tokens;
  passwords: Passwords;
}) {
  const {
    verifyAccessToken,

    findRefreshSession,
    rotate,
    signRefreshToken,
    issueRefreshToken,
    revokeRefreshTokenByJti,

    signAccessToken,
    verifyRefreshToken,
  } = tokens;
  async function issueTokens(user: CurrentUser) {
    const accessToken = signAccessToken(user);
    const refreshToken = await issueRefreshToken(user).catch((error) => {
      logger?.error({ err: describeError(error) }, 'Could not store refresh token');
      return undefined;
    });
    return { ok: true, accessToken, refreshToken, user: sanitizeUser(user) };
  }
  function sanitizeUser(row: CurrentUser) {
    return {
      id: row.id,
      email: row.email,
      role: row.role,
      username: row.username,
      displayName: row.display_name,
      avatarUrl: row.avatar_url,
      headline: row.headline,
      level: row.level,
    };
  }

  async function getUserWithProfileByEmail(email: string) {
    const result = await repo.byEmail(email);

    return result.rows[0] || null;
  }

  async function getUserWithProfileById(userId: string) {
    const result = await repo.byId(userId);

    return result.rows[0] || null;
  }

  function makeUsernameSeed(email: string) {
    const base =
      email
        .split('@')[0]
        .toLowerCase()
        .replace(/[^a-z0-9_]/g, '')
        .slice(0, 20) || 'learner';
    return `${base}_${crypto.randomUUID().slice(0, 6)}`;
  }

  async function registerUser({ email, password, username, displayName, timeZone }: Credentials) {
    if (!email || !password) {
      throw new AppError('INVALID_INPUT', 'Email and password are required.');
    }

    if (String(password).length < 8) {
      throw new AppError('INVALID_INPUT', 'Password must be at least 8 characters.');
    }

    // Before the transaction: a waiting job must not hold a database connection.
    const passwordHash = await passwords.hash(password);

    const fullUser = await repo.transaction(async (client, tx) => {
      const existingUser = await client.existingEmail(email);

      if (existingUser.rows.length > 0) {
        throw new AppError('EMAIL_TAKEN');
      }

      const safeUsername = (username || makeUsernameSeed(email)).trim().toLowerCase();
      const usernameExists = await client.existingUsername(safeUsername);

      if (usernameExists.rows.length > 0) {
        throw new AppError('USERNAME_TAKEN');
      }

      const userInsert = await client.insertUser(email, passwordHash);

      const user = userInsert.rows[0];

      const profileInsert = await client.insertProfile(
        user.id,
        safeUsername,
        displayName || safeUsername,
        'Future-ready learner',
        defaultAvatarUrl(safeUsername),
      );

      await client.insertSettings(user.id);
      if (timeZone !== undefined) await saveTimeZone(user.id, timeZone, tx);

      return {
        ...user,
        ...profileInsert.rows[0],
      };
    });
    return issueTokens(fullUser);
  }
  async function loginUser({ email, password, timeZone }: Credentials) {
    if (!email || !password) {
      throw new AppError('INVALID_INPUT', 'Email and password are required.');
    }

    const user = await getUserWithProfileByEmail(email);

    if (!user?.password_hash) {
      throw new AppError('INVALID_CREDENTIALS');
    }

    const isValidPassword = await passwords.compare(password, user.password_hash);

    if (!isValidPassword) {
      throw new AppError('INVALID_CREDENTIALS');
    }

    assertUsable(user);
    if (timeZone === undefined) await repo.touch(user.id);
    else await repo.transaction(async (client, tx) => {
      await client.touch(user.id);
      await saveTimeZone(user.id, timeZone, tx);
    });

    return issueTokens(user);
  }

  async function refreshUserToken(refreshToken?: string, timeZone?: string) {
    if (!refreshToken) {
      throw new AppError('UNAUTHENTICATED', 'Refresh token is required.');
    }

    const payload = verifyRefreshToken(refreshToken);
    const ended = () => new AppError('UNAUTHENTICATED', 'Refresh session is no longer valid.');
    if (!(await findRefreshSession(payload.jti))) throw ended();

    // Read the user before rotating: a database failure must not use the token up.
    const user = await getUserWithProfileById(payload.sub);

    if (!user) {
      throw new AppError('UNAUTHENTICATED', 'User not found.');
    }

    assertUsable(user);
    if (timeZone !== undefined && timeZone !== user.timezone)
      await repo.transaction((_, tx) => saveTimeZone(user.id, timeZone, tx));
    const jti = await rotate(payload.jti, payload.sub);

    if (!jti) throw ended();

    return {
      ok: true,
      accessToken: signAccessToken(user),
      refreshToken: signRefreshToken(user, jti),
      user: sanitizeUser(user),
    };
  }

  async function logoutUser(refreshToken?: string) {
    if (refreshToken) {
      try {
        const payload = verifyRefreshToken(refreshToken);
        await revokeRefreshTokenByJti(payload.jti);
      } catch {
        // Ignore invalid refresh token during logout.
      }
    }

    return { ok: true, message: 'Logged out successfully.' };
  }

  async function getMe(user: CurrentUser) {
    return { ok: true, user: sanitizeUser(user) };
  }

  async function authenticate(token: string, lookupFailed?: (userId: string) => void) {
    const payload = verifyAccessToken(token);
    const result = await repo.activeUser(payload.sub).catch((error: unknown) => {
      lookupFailed?.(payload.sub);
      throw error;
    });

    if (result.rows[0]) assertUsable(result.rows[0]);
    return result.rows[0];
  }
  return {
    registerUser,
    loginUser,
    refreshUserToken,
    logoutUser,
    getMe,
    authenticate,
    authenticateSocket: authenticate,
  };
}
export type AuthService = ReturnType<typeof createAuthService>;
