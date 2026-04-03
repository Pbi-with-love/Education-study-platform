import { query } from '../db.js';
import { verifyAccessToken } from '../lib/auth.js';

export async function authenticate(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const [, token] = authHeader.split(' ');

    if (!token) {
      return res.status(401).json({
        ok: false,
        message: 'Access token is required.',
      });
    }

    const payload = verifyAccessToken(token);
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
        WHERE u.id = $1 AND u.status = 'active'
        LIMIT 1
      `,
      [payload.sub],
    );

    const user = result.rows[0];

    if (!user) {
      return res.status(401).json({
        ok: false,
        message: 'User not found.',
      });
    }

    req.user = user;
    return next();
  } catch (error) {
    return res.status(401).json({
      ok: false,
      message: 'Invalid or expired access token.',
    });
  }
}
