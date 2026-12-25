import { randomBytes } from 'node:crypto';
import { createShareSchema, type Share, type ShareLink } from '@nexus/contracts';
import { AppError } from '../../../platform/appError.ts';
import type { ProgressRepository, ShareRow } from '../repositories/repository.ts';
import type { Dependencies } from './service.ts';

const MAX_LINKS = 10;
const CODE = /^[A-Za-z0-9_-]{22}$/;
export const notFound = () => new AppError('SHARE_NOT_FOUND', 'This link does not work.', 404);

export function createShareService({ repo, identity, metrics }: {
  repo: ProgressRepository;
  identity: Dependencies['identity'];
  metrics: (userId: string) => Promise<{ totalMinutes: number; focusMinutes: number; currentStreak: number }>;
}) {
  // The one builder of what a visitor and the owner see. Fields are picked by name, never spread.
  async function publicShares(userId: string, rows: ShareRow[]) {
    const profile = rows.some((row) => row.show_name)
      ? (await identity.publicProfiles([userId])).get(userId)
      : undefined;
    // Without a display name the username is stored as one, and it must not show.
    const name = profile && profile.displayName !== profile.username ? profile.displayName || null : null;
    const badges = await repo.badges([...new Set(rows.flatMap((row) => row.badge_codes))]);
    const byCode = new Map(badges.rows.map((badge) => [badge.code, badge]));
    return rows.map((row): Share => ({
      name: row.show_name ? name : null,
      badges: row.badge_codes.map((code) => {
        const { name, description, rarity } = byCode.get(code)!;
        return { name, description, rarity };
      }),
      studyMinutes: row.study_minutes,
      focusMinutes: row.focus_minutes,
      streakDays: row.streak_days,
      asOf: row.created_at.toISOString().slice(0, 10),
    }));
  }
  async function links(userId: string, rows: ShareRow[]): Promise<ShareLink[]> {
    const shares = await publicShares(userId, rows);
    return rows.map((row, i) => ({ code: row.code, createdAt: row.created_at.toISOString(), share: shares[i] }));
  }

  async function create(userId: string, body: unknown) {
    const ticked = createShareSchema.parse(body);
    const earned = new Set((await repo.profileAchievements(userId)).rows.map((badge) => badge.code));
    if (ticked.badges.some((code) => !earned.has(code)))
      throw new AppError('INVALID_INPUT', 'You have not earned this badge.');
    // Read before the transaction: it must not wait for a second connection while holding one.
    const now = await metrics(userId);
    const row = await repo.transaction(async (client, tx) => {
      await client.lockUser(userId);
      // The account may have been deleted while we waited.
      if (!await identity.timeZone(userId, tx)) throw new AppError('UNAUTHENTICATED');
      if (await client.countShares(userId) >= MAX_LINKS)
        throw new AppError('SHARE_LIMIT', 'You have 10 links. Take one back first.', 409);
      return client.insertShare({
        code: randomBytes(16).toString('base64url'),
        user_id: userId,
        show_name: ticked.showName,
        badge_codes: ticked.badges,
        study_minutes: ticked.studyMinutes ? now.totalMinutes : null,
        focus_minutes: ticked.focusMinutes ? now.focusMinutes : null,
        streak_days: ticked.streakDays ? now.currentStreak : null,
      });
    });
    return (await links(userId, [row]))[0];
  }

  const list = async (userId: string) => links(userId, (await repo.shares(userId)).rows);
  async function remove(userId: string, code: string) {
    if (CODE.test(code)) await repo.deleteShare(userId, code);
  }
  async function open(code: string) {
    const row = CODE.test(code) ? (await repo.share(code)).rows[0] : undefined;
    if (!row) throw notFound();
    return (await publicShares(row.user_id, [row]))[0];
  }
  return { create, list, remove, open };
}
export type ShareService = ReturnType<typeof createShareService>;
