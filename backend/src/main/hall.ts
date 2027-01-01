import type { HallScope, HallStamp, HallSyncResult } from '@nexus/contracts';
import { AppError } from '../platform/appError.ts';
import type { RoomSocket } from '../platform/socket.ts';

type Projection = Exclude<HallScope, 'preferences'>;
type Versions = HallSyncResult['revisions'];
type PreferenceClock = { offset: number; known: number; sent: number; unavailable: boolean };

export function createHall(epoch: string, now: () => number) {
  const subscriptions = new Map<string, Map<RoomSocket, Set<HallScope>>>();
  const tableWatermarks = new WeakMap<RoomSocket, number>();
  const projections = new Map<string, Pick<Versions, Projection>>();
  const preferences = new Map<string, PreferenceClock>();
  const empty = { tables: 0, friends: 0 };
  // One counter for what everybody sees in the hall, so later subscribers count those changes too.
  let tables = 0;
  let tableFlush: NodeJS.Timeout | undefined;

  function views(userId: string) {
    const own = projections.get(userId) ?? empty;
    return { tables: tables + own.tables, friends: own.friends };
  }

  function stamp(revision: number, time: number): HallStamp {
    return { epoch, revision, serverTime: new Date(time).toISOString(), validUntil: new Date(time + 30_000).toISOString() };
  }

  function publish(userId: string, scope: HallScope, revision: number) {
    for (const [tab, scopes] of subscriptions.get(userId) ?? []) {
      if (!scopes.has(scope) || !tab.connected || tab.data.revoked) continue;
      if (scope === 'tables') {
        if (revision <= (tableWatermarks.get(tab) ?? 0)) continue;
        tableWatermarks.set(tab, revision);
      }
      tab.emit('hall:invalidate', { epoch, scope, revision });
    }
  }

  function remove(socket: RoomSocket) {
    const userId = socket.data.user.id;
    const tabs = subscriptions.get(userId);
    tabs?.delete(socket);
    if (tabs?.size === 0) subscriptions.delete(userId);
  }

  function subscribe(socket: RoomSocket, scopes: HallScope[]): HallSyncResult {
    if (!socket.connected || socket.data.revoked) throw new AppError('UNAUTHENTICATED');
    const userId = socket.data.user.id;
    const hadTables = subscriptions.get(userId)?.get(socket)?.has('tables');
    if (scopes.length === 0) remove(socket);
    else {
      const tabs = subscriptions.get(userId) ?? new Map();
      tabs.set(socket, new Set(scopes));
      subscriptions.set(userId, tabs);
    }
    const revisions = views(userId);
    // The watermark below makes a pending flush skip this tab, so send what it still owes now.
    if (hadTables && scopes.includes('tables') && revisions.tables > (tableWatermarks.get(socket) ?? 0))
      socket.emit('hall:invalidate', { epoch, scope: 'tables', revision: revisions.tables });
    tableWatermarks.set(socket, revisions.tables);
    return { epoch, revisions: { ...revisions, preferences: preferences.get(userId)?.known ?? 0 } };
  }

  function preferenceClock(userId: string) {
    const clock = preferences.get(userId) ?? { offset: 0, known: 0, sent: 0, unavailable: false };
    preferences.set(userId, clock);
    return clock;
  }

  // A read started before an outage can't confirm data at the watermark issued for recovery.
  function capture(userId: string) {
    const clock = preferenceClock(userId);
    const { offset } = clock;
    const time = now();
    return (storedRevision: number) => {
      if (offset !== clock.offset) throw new AppError('HALL_UNAVAILABLE', 'Hall preferences changed during verification.', 503);
      const revision = storedRevision + offset;
      clock.known = Math.max(clock.known, revision);
      clock.unavailable = false;
      return stamp(revision, time);
    };
  }

  function committed(userId: string, storedRevision: number) {
    const clock = preferenceClock(userId);
    const revision = storedRevision + clock.offset;
    clock.known = Math.max(clock.known, revision);
    if (revision <= clock.sent) return;
    clock.sent = revision;
    publish(userId, 'preferences', revision);
  }

  function unavailable(userId: string) {
    const clock = preferenceClock(userId);
    if (clock.unavailable) return;
    clock.unavailable = true;
    clock.offset += 1;
    clock.known += 1;
    clock.sent = clock.known;
    publish(userId, 'preferences', clock.known);
  }

  return {
    subscribe,
    remove,
    forget(userId: string) {
      preferences.delete(userId);
      projections.delete(userId);
      subscriptions.delete(userId);
    },
    preferenceVersions: { capture, committed, unavailable },
    // Capture before the authorized read. A concurrent invalidation leaves the response at its old revision.
    projectionStamp(scope: Projection, userId: string) {
      return stamp(views(userId)[scope], now());
    },
    invalidate(scope: Projection, userIds: Iterable<string>) {
      for (const userId of new Set(userIds)) {
        const revisions = projections.get(userId) ?? { ...empty };
        projections.set(userId, revisions);
        revisions[scope]++;
        publish(userId, scope, views(userId)[scope]);
      }
    },
    // Advance on each change so a read started during a burst still gets its own watermark.
    invalidateTables() {
      tables++;
      tableFlush ??= setTimeout(() => {
        tableFlush = undefined;
        for (const userId of subscriptions.keys()) publish(userId, 'tables', views(userId).tables);
      }, 50).unref();
    },
  };
}
