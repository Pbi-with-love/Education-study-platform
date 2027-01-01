import type { Database } from '../../../platform/db.ts';
import type { HallPreferences, HallStamp } from '@nexus/contracts';
import { AppError } from '../../../platform/appError.ts';
import { describeError, type Logger } from '../../../platform/logger.ts';
import { changePreference, projectPreferences, type PreferenceChange } from '../policies/hallPreferences.ts';
import type { AuthRepository } from '../repositories/repository.ts';
import { assertUsable } from './service.ts';

export type HallPreferenceVersions = {
  capture: (userId: string) => (storedRevision: number) => HallStamp;
  unavailable: (userId: string) => void;
  /** shown: the stored visibility was public before or after the change, so others can see a difference. */
  committed: (userId: string, storedRevision: number, field: PreferenceChange['field'], shown: boolean) => void;
};

export function hallUnavailable() {
  return new AppError('HALL_UNAVAILABLE', 'Hall preferences could not be verified.', 503);
}

function revision(row: { visibilityRevision: number; appearanceRevision: number }) {
  return row.visibilityRevision + row.appearanceRevision;
}

export function createHallPreferences(repo: Pick<AuthRepository, 'transaction'>, versions: HallPreferenceVersions, logger?: Logger,
  appearanceChanged?: (userId: string, tx: Database) => Promise<(() => void) | undefined>) {
  async function verify<T>(work: () => Promise<T>, unavailable?: () => void) {
    try {
      return await work();
    } catch (error) {
      if (error instanceof AppError) throw error;
      logger?.error({ err: describeError(error) }, '[hall preferences]');
      unavailable?.();
      throw hallUnavailable();
    }
  }

  async function requireAccount(client: Pick<AuthRepository, 'activeUser' | 'lockAccount'>, userId: string,
    mode: 'share' | 'save') {
    await client.lockAccount(userId, mode);
    const account = (await client.activeUser(userId)).rows[0];
    if (!account) throw new AppError('UNAUTHENTICATED');
    assertUsable(account);
  }

  function read<T>(userId: string, use: (result: HallPreferences) => T) {
    return verify(() => repo.transaction(async client => {
      await requireAccount(client, userId, 'share');
      const stamp = versions.capture(userId);
      const row = await client.hallPreferences(userId);
      return use({ ok: true, ...projectPreferences(row), stamp: stamp(revision(row)) });
    }), () => versions.unavailable(userId));
  }

  return {
    read,
    unavailable: versions.unavailable,
    async write(userId: string, change: PreferenceChange): Promise<HallPreferences> {
      let verified = false;
      const result = await verify(() => repo.transaction(async (client, tx) => {
        await requireAccount(client, userId, 'save');
        const stamp = versions.capture(userId);
        const current = await client.hallPreferences(userId);
        verified = true;
        const row = changePreference(current, change);
        if (row !== current) await client.saveHallPreferences(userId, row);
        const publish = row !== current && change.field === 'appearance' ? await appearanceChanged?.(userId, tx) : undefined;
      const shown = current.visibility === 'public' || row.visibility === 'public';
      return { row, changed: row !== current, shown, stamp, publish };
      }), () => {
        // A failed save or commit leaves the previously verified snapshot unchanged.
        if (!verified) versions.unavailable(userId);
      });
      if (result.changed) versions.committed(userId, revision(result.row), change.field, result.shown);
      result.publish?.();
      return { ok: true, ...projectPreferences(result.row), stamp: result.stamp(revision(result.row)) };
    },
  };
}
export type HallPreferencesService = ReturnType<typeof createHallPreferences>;
