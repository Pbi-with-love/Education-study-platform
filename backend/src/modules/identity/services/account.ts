import { AppError } from '../../../platform/appError.ts';
import { Conflict, isConflict, type Database } from '../../../platform/db.ts';
import { forgetUser } from '../../../platform/events.ts';
import { describeError, type Logger } from '../../../platform/logger.ts';
import { lockAdmins, countAdmins, type AuthRepository } from '../repositories/repository.ts';
import type { Passwords } from './passwords.ts';
import { projectPreferences } from '../policies/hallPreferences.ts';

/** What the other modules add to the export and to the deletion of an account. */
export type AccountPorts = {
  exporters?: Record<string, (userId: string, tx: Database) => Promise<object>>;
  // In lock order. The returned function runs after the commit.
  releasers?: ((userId: string, tx: Database) => Promise<() => void | Promise<void>>)[];
  // Capture retained data once in-flight writes referencing this account have settled.
  releaseLocked?: (userId: string, tx: Database) => Promise<() => void>;
  // Whether something still needs releasing, such as a room created while we worked.
  remains?: (userId: string, tx: Database) => Promise<boolean>;
  disconnect?: (userId: string) => void;
};
const ATTEMPTS = 5;

export function createAccountService({ repo, passwords, logger, exporters = {}, releasers = [], releaseLocked,
  remains = async () => false, disconnect = () => {},
}: AccountPorts & { repo: AuthRepository; passwords: Passwords; logger?: Logger }) {
  // shortcut: built in memory, stream it when someone has more than about 100,000 messages.
  function exportData(userId: string) {
    return repo.transaction(async (client, tx) => {
      await client.repeatableRead();
      const data: Record<string, object> = { identity: {
        ...await client.exportOwn(userId),
        hallPreferences: projectPreferences(await client.hallPreferences(userId)),
      } };
      for (const [key, read] of Object.entries(exporters)) data[key] = await read(userId, tx);
      return data;
    });
  }

  function erase(userId: string) {
    return repo.transaction(async (client, tx) => {
      await lockAdmins(tx);
      if ((await client.activeUser(userId)).rows[0]?.role === 'admin' && await countAdmins(tx) === 1)
        throw new AppError('LAST_ADMIN');
      const after = [];
      for (const release of releasers) after.push(await release(userId, tx));
      await forgetUser(tx, userId);
      await client.lockUser(userId);
      await client.lockAccount(userId);
      if (await remains(userId, tx)) throw new Conflict();
      // Events written by those we just waited for.
      await forgetUser(tx, userId);
      // Notify room subscribers before a post-commit room closure detaches them.
      if (releaseLocked) after.unshift(await releaseLocked(userId, tx));
      await client.deleteUser(userId);
      return after;
    });
  }

  async function deleteAccount(userId: string, password: string) {
    const hash = (await repo.passwordHash(userId)).rows[0]?.password_hash;
    if (!hash || !await passwords.compare(password, hash)) throw new AppError('WRONG_PASSWORD');
    let after: Awaited<ReturnType<typeof erase>>;
    for (let attempt = 1; ; attempt++) {
      try {
        after = await erase(userId);
        break;
      } catch (error) {
        if (attempt === ATTEMPTS || !isConflict(error)) throw error;
      }
    }
    // The account is gone: one failing step must not stop the others.
    for (const run of after) {
      try {
        await run();
      } catch (error) {
        logger?.error({ err: describeError(error) }, '[account]');
      }
    }
    disconnect(userId);
  }

  return { exportData, deleteAccount };
}
export type AccountService = ReturnType<typeof createAccountService>;
