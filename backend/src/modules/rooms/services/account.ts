import { Conflict, type Database } from '../../../platform/db.ts';
import type { RoomRepository } from '../repositories/repository.ts';
import type { ClosedStays, RoomSessions } from './service.ts';

export function createRoomAccount(repo: RoomRepository,
  sessions: Pick<RoomSessions, 'openRooms' | 'longestPresent' | 'endSessions' | 'memberChanged'>,
  announceClosed: (roomId: string, userId: string, closed: ClosedStays) => void) {
  async function concerned(userId: string, tx: Database) {
    const hosted = (await repo.within(tx).activeHosted(userId)).rows.map(row => row.id);
    return new Set([...hosted, ...await sessions.openRooms(userId, tx)]);
  }

  async function release(userId: string, tx: Database) {
    const client = repo.within(tx);
    // All room locks come before the first session lock.
    const locked = await concerned(userId, tx);
    await client.lockRooms([...locked]);
    if ([...await concerned(userId, tx)].some(id => !locked.has(id))) throw new Conflict();
    const after: (() => void | Promise<void>)[] = [];
    for (const { id } of (await client.activeHosted(userId)).rows) {
      const next = (await client.successor(id, userId)).rows[0]?.user_id
        ?? await sessions.longestPresent(id, userId, tx);
      if (next) {
        await client.passOn(id, next);
        after.push(() => sessions.memberChanged(id, next));
      } else {
        await client.archive(id);
        const closed = await sessions.endSessions(id, tx);
        after.push(() => announceClosed(id, userId, closed));
      }
    }
    await client.deleteReportsAbout(userId);
    return async () => {
      const results = await Promise.allSettled(after.map(async run => run()));
      for (const result of results) if (result.status === 'rejected') throw result.reason;
    };
  }

  async function exportData(userId: string, tx: Database) {
    const client = repo.within(tx);
    return {
      hosted: (await client.ownRooms(userId)).rows,
      memberships: (await client.ownMemberships(userId)).rows,
      reports: (await client.ownReports(userId)).rows,
    };
  }

  return { release, exportData, holds: async (userId: string, tx: Database) => (await concerned(userId, tx)).size > 0 };
}
